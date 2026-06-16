import { RequestHandler } from "express";
import { query, getClient } from "../db.js";
import { z } from "zod";
import crypto from "crypto";
import { fileTypeFromBuffer } from "file-type";
import { uploadFile, deleteFile, getPresignedUrl, getPresignedViewUrl, downloadFileStream } from "../storage.js";
import { encryptBuffer, createDecryptStream } from "../lib/encryption.js";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { processImageForFaces, matchDetectedFacesToUser } from "../lib/faceRecognition.js";

async function queueMlJob(userId: number, fileId: number, buffer: Buffer, mime: string) {
  if (!mime.startsWith("image/")) {
    buffer.fill(0); // Wipe memory
    return;
  }
  
  try {
    const descriptors = await processImageForFaces(buffer);
    if (descriptors.length === 0) return;

    // 1. Storage all detected descriptors for future re-matching
    for (const desc of descriptors) {
      await query(
        `INSERT INTO face_descriptors (file_id, descriptor) VALUES ($1, $2::jsonb)`,
        [fileId, JSON.stringify(Array.from(desc))]
      );
    }

    // 2. Initial match against current connections
    const res = await query(
      `SELECT u.id, f.embedding 
       FROM users u
       JOIN face_embeddings f ON f.user_id = u.id
       WHERE u.id = $1 OR u.id IN (
         SELECT user1_id FROM connections WHERE user2_id = $1 AND status = 'accepted'
         UNION
         SELECT user2_id FROM connections WHERE user1_id = $1 AND status = 'accepted'
       )`,
      [userId]
    );

    console.log(`[ML Worker] Found ${descriptors.length} faces in file ${fileId}. Comparing with ${res.rows.length} embeddings.`);

    for (const row of res.rows) {
       const embArr = typeof row.embedding === 'string' ? JSON.parse(row.embedding) : row.embedding;
       const baseEmb = new Float32Array(Object.values(embArr));
       
       const match = matchDetectedFacesToUser(descriptors, baseEmb);
       console.log(`[ML Worker] File ${fileId} vs User ${row.id}: Match=${match.isPresent}, Conf=${match.confidence.toFixed(2)}`);
       if (match.isPresent) {
         await query(
           `INSERT INTO file_tags (file_id, user_id, confidence_score) VALUES ($1, $2, $3)`,
           [fileId, row.id, match.confidence]
         );
       }
    }
  } catch (err) {
    console.error(`[ML Worker] Error processing file ${fileId}:`, err);
  } finally {
    // Forensics: strict memory wipe
    buffer.fill(0);
  }
}

/**
 * Re-scans all files owned by a user against their connections.
 * This should be triggered when a new connection is accepted or a profile face is set.
 */
export async function reMatchUserFiles(ownerId: number, targetUserId?: number) {
  try {
    // Fetch all cached descriptors for files owned by this user
    const descriptorsRes = await query(
      `SELECT fd.file_id, fd.descriptor
       FROM face_descriptors fd
       JOIN files f ON f.id = fd.file_id
       WHERE f.owner_id = $1`,
      [ownerId]
    );

    if (descriptorsRes.rows.length === 0) return;

    // Fetch target user(s) embeddings
    let usersQuery = `
      SELECT u.id, f.embedding 
      FROM users u
      JOIN face_embeddings f ON f.user_id = u.id
      WHERE u.id = $1 OR u.id IN (
         SELECT user1_id FROM connections WHERE user2_id = $1 AND status = 'accepted'
         UNION
         SELECT user2_id FROM connections WHERE user1_id = $1 AND status = 'accepted'
      )
    `;
    const queryParams: any[] = [ownerId];

    if (targetUserId) {
      usersQuery += ` AND u.id = $2`;
      queryParams.push(targetUserId);
    }

    const usersRes = await query(usersQuery, queryParams);
    if (usersRes.rows.length === 0) return;

    // Group descriptors by file_id for efficient processing
    const fileMap = new Map<number, Float32Array[]>();
    for (const row of descriptorsRes.rows) {
      const descArr = typeof row.descriptor === 'string' ? JSON.parse(row.descriptor) : row.descriptor;
      const desc = new Float32Array(Object.values(descArr));
      if (!fileMap.has(row.file_id)) fileMap.set(row.file_id, []);
      fileMap.get(row.file_id)!.push(desc);
    }

    for (const userRow of usersRes.rows) {
      const embArr = typeof userRow.embedding === 'string' ? JSON.parse(userRow.embedding) : userRow.embedding;
      const baseEmb = new Float32Array(Object.values(embArr));

      for (const [fileId, descriptors] of fileMap.entries()) {
        const match = matchDetectedFacesToUser(descriptors, baseEmb);
        if (match.isPresent) {
          await query(
            `INSERT INTO file_tags (file_id, user_id, confidence_score)
             VALUES ($1, $2, $3)
             ON CONFLICT (file_id, user_id) DO UPDATE SET confidence_score = EXCLUDED.confidence_score`,
            [fileId, userRow.id, match.confidence]
          );
        }
      }
    }
  } catch (err) {
    console.error(`[AI Re-Match] Failed for user ${ownerId}:`, err);
  }
}


type UploadedFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/quicktime",
  "application/pdf",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

function getSubdir(mimetype: string): string {
  if (mimetype.startsWith("image/")) return "images";
  if (mimetype.startsWith("video/")) return "videos";
  if (mimetype === "application/pdf") return "pdf";
  return "docs";
}

export const handleUpload: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const rawFolderId = req.body.folder_id;
    const folderId =
      rawFolderId === undefined || rawFolderId === null || rawFolderId === "" || rawFolderId === "null"
        ? null
        : parseInt(rawFolderId, 10);
    if (rawFolderId !== undefined && folderId !== null && Number.isNaN(folderId)) {
      return res.status(400).json({ error: "Invalid folder_id" });
    }
    if (folderId !== null) {
      const folder = await query("SELECT id FROM folders WHERE id = $1 AND owner_id = $2", [folderId, userId]);
      if (folder.rows.length === 0) return res.status(404).json({ error: "Folder not found" });
    }

    const files = (req as any).files as UploadedFile[];
    if (!files || files.length === 0) {
      return res.status(400).json({ error: "No files provided" });
    }

    // ── Enforce Storage Quota ──
    const limitBytes = parseInt(process.env.STORAGE_LIMIT_PER_USER_BYTES || "209715200", 10);
    const usageResult = await query(
      "SELECT COALESCE(SUM(size), 0) as total FROM files WHERE owner_id = $1 AND id NOT IN (SELECT file_id FROM trash)",
      [userId]
    );
    const currentUsage = parseInt(usageResult.rows[0].total, 10);
    const incomingSize = files.reduce((acc, f) => acc + f.size, 0);

    if (currentUsage + incomingSize > limitBytes) {
      const remaining = Math.max(0, limitBytes - currentUsage);
      const remainingMB = (remaining / (1024 * 1024)).toFixed(1);
      return res.status(400).json({
        error: `Storage limit exceeded. You only have ${remainingMB} MB of free space remaining.`,
      });
    }

    const uploadedFiles = [];

    for (const file of files) {
      const detected = await fileTypeFromBuffer(file.buffer);
      let verifiedMime: string;

      if (detected) {
        verifiedMime = detected.mime;
      } else {
        if (file.mimetype === "text/plain") {
          const text = new TextDecoder("utf-8", { fatal: true });
          try {
            text.decode(file.buffer);
            verifiedMime = "text/plain";
          } catch {
            return res.status(400).json({ error: "File declared as text/plain but contains invalid UTF-8" });
          }
        } else {
          return res.status(400).json({ error: `Unable to verify file type for: ${file.originalname}` });
        }
      }

      if (!ALLOWED_TYPES.includes(verifiedMime)) {
        return res.status(400).json({ error: `Invalid file type: ${verifiedMime}` });
      }

      let safeName = file.originalname.replace(/.*[\/\\]/, "");
      safeName = safeName.replace(/[^a-zA-Z0-9._-]/g, "_");
      if (!safeName || /^\.+$/.test(safeName)) safeName = "unnamed_file";

      const storageKey = `${userId}/${getSubdir(verifiedMime)}/${crypto.randomUUID()}-${safeName}`;

      // ── Encrypt file before upload (Hardened DEK/KEK hierarchy) ──
      const { ciphertext, metadata } = await encryptBuffer(file.buffer);

      // Upload encrypted ciphertext
      await uploadFile(storageKey, ciphertext, "application/octet-stream");

      const result = await query(
        `INSERT INTO files (filename, filetype, size, path, owner_id, folder_id, tags, upload_date,
                           is_encrypted, data_iv, data_tag, encrypted_dek, dek_iv, dek_tag, key_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW(), TRUE, $8, $9, $10, $11, $12, $13)
         RETURNING id, filename, filetype, size, upload_date, tags, folder_id`,
        [file.originalname, verifiedMime, file.size, storageKey, userId, folderId, "[]",
         metadata.dataIv, metadata.dataTag, metadata.encryptedDek, metadata.dekIv, metadata.dekTag, metadata.keyVersion]
      );

      uploadedFiles.push(result.rows[0]);

      // Trigger background ML job without awaiting (allows fast response to user)
      queueMlJob(userId, result.rows[0].id, file.buffer, verifiedMime).catch(console.error);
    }

    res.json({ files: uploadedFiles });
  } catch (error) {
    console.error("Upload error:", error);
    res.status(500).json({ error: "Upload failed" });
  }
};



export const handleListFiles: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const { type, search, folder_id } = req.query;
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 50));
    const offset = (page - 1) * limit;

    let whereClause = "owner_id = $1";
    const params: (string | number)[] = [userId];

    if (type === "trash") {
      whereClause += " AND id IN (SELECT file_id FROM trash)";
    } else {
      whereClause += " AND id NOT IN (SELECT file_id FROM trash)";
      if (folder_id !== undefined) {
        if (folder_id === "" || folder_id === "null") {
          whereClause += " AND folder_id IS NULL";
        } else {
          const parsedFolderId = parseInt(folder_id as string, 10);
          if (Number.isNaN(parsedFolderId)) {
            return res.status(400).json({ error: "Invalid folder_id" });
          }
          whereClause += " AND folder_id = $" + (params.length + 1);
          params.push(parsedFolderId);
        }
      }
      if (type && type !== "all") {
        whereClause += " AND filetype LIKE $" + (params.length + 1);
        params.push(`${type}%`);
      }
    }

    if (search) {
      whereClause +=
        " AND (filename ILIKE $" +
        (params.length + 1) +
        " OR tags::text ILIKE $" +
        (params.length + 2) +
        ")";
      params.push(`%${search}%`, `%${search}%`);
    }

    const countResult = await query(`SELECT COUNT(*) FROM files WHERE ${whereClause}`, params);
    const total = parseInt(countResult.rows[0].count, 10);

    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const result = await query(
      `SELECT id, filename, filetype, size, upload_date, tags, folder_id FROM files WHERE ${whereClause} ORDER BY upload_date DESC LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      [...params, limit, offset]
    );

    res.setHeader("Cache-Control", "no-store");
    res.json({ files: result.rows, total, page, limit });
  } catch (error) {
    console.error("List files error:", error);
    res.status(500).json({ error: "Failed to list files" });
  }
};

export const handleDownloadFile: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;
    const { view } = req.query;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await query(
      `SELECT f.id, f.filename, f.path, f.filetype, f.size, f.is_encrypted,
              f.data_iv, f.data_tag, f.encrypted_dek, f.dek_iv, f.dek_tag, f.key_version
       FROM files f
       LEFT JOIN shared_items s ON (s.file_id = f.id AND s.shared_with_user_id = $2)
       WHERE f.id = $1 AND (f.owner_id = $2 OR s.id IS NOT NULL)`,
      [fileId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "File not found" });

    const file = result.rows[0];

    // ── Encrypted files: decrypt server-side with streaming ──
    if (file.is_encrypted) {
      const encryptedWebStream = await downloadFileStream(file.path);
      const encryptedStream = Readable.fromWeb(encryptedWebStream as any);

      let decryptStream: any;
      try {
        decryptStream = await createDecryptStream({
          dataIv: file.data_iv,
          dataTag: file.data_tag,
          encryptedDek: file.encrypted_dek,
          dekIv: file.dek_iv,
          dekTag: file.dek_tag,
          keyVersion: file.key_version,
        }, { fileId, userId });
      } catch (err) {
        console.error("Decryption stream init error for file", fileId);
        return res.status(500).json({ error: "File decryption failed" });
      }

      // Set headers
      res.setHeader("Content-Type", file.filetype);
      res.setHeader("Content-Length", file.size);
      if (view === "inline") {
        res.setHeader("Content-Disposition", "inline");
      } else {
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${encodeURIComponent(file.filename)}"`
        );
      }

      // Stream the decryption to the response
      try {
        await pipeline(encryptedStream, decryptStream, res);
        return; // Success
      } catch (err: any) {
        console.error("Streaming decryption error:", err.message);
        if (!res.headersSent) {
          return res.status(500).json({ error: "Decryption stream failed" });
        }
        return;
      }
    }

    // ── Legacy unencrypted files: presigned URL redirect ──
    const url =
      view === "inline"
        ? await getPresignedViewUrl(file.path, file.filetype)
        : await getPresignedUrl(file.path, file.filename);

    res.redirect(302, url);
  } catch (error) {
    console.error("Download error:", error);
    res.status(500).json({ error: "Download failed" });
  }
};

export const handleDeleteFile: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await query(
      "SELECT id FROM files WHERE id = $1 AND owner_id = $2 AND id NOT IN (SELECT file_id FROM trash)",
      [fileId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "File not found" });

    await query("INSERT INTO trash (file_id) VALUES ($1)", [fileId]);
    res.json({ success: true });
  } catch (error) {
    console.error("Delete error:", error);
    res.status(500).json({ error: "Delete failed" });
  }
};

export const handlePermanentDeleteFile: RequestHandler = async (req, res) => {
  const client = await getClient();
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    await client.query("BEGIN");

    const result = await client.query(
      "SELECT files.id, files.path FROM files JOIN trash ON files.id = trash.file_id WHERE files.id = $1 AND files.owner_id = $2",
      [fileId, userId]
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "File not found in trash" });
    }

    const file = result.rows[0];

    // Check if the file is shared with anyone
    const sharedCheck = await client.query(
      "SELECT shared_with_user_id FROM shared_items WHERE file_id = $1 LIMIT 1",
      [fileId]
    );

    if (sharedCheck.rows.length > 0) {
      // The file is shared. Transfer ownership to the partner to preserve it for them.
      const newOwnerId = sharedCheck.rows[0].shared_with_user_id;

      await client.query("UPDATE files SET owner_id = $1 WHERE id = $2", [newOwnerId, fileId]);
      await client.query("DELETE FROM trash WHERE file_id = $1", [fileId]);
      
      await client.query("COMMIT");
      // Note: We do NOT delete the file from Supabase storage because the partner now owns it.
      return res.json({ success: true, message: "File removed from your account, but preserved for your partner" });
    } else {
      // Not shared. Safe to completely delete everything.
      await client.query("DELETE FROM trash WHERE file_id = $1", [fileId]);
      await client.query("DELETE FROM files WHERE id = $1", [fileId]);
      await client.query("COMMIT");

      await deleteFile(file.path);
      return res.json({ success: true, message: "File permanently deleted" });
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Permanent delete error:", error);
    res.status(500).json({ error: "Permanent delete failed" });
  } finally {
    client.release();
  }
};

export const handleRenameFile: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;
    const { filename } = req.body;

    if (!userId || !filename) return res.status(400).json({ error: "Missing required fields" });

    const result = await query(
      "UPDATE files SET filename = $1 WHERE id = $2 AND owner_id = $3 RETURNING id, filename",
      [filename, fileId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "File not found" });

    res.json({ file: result.rows[0] });
  } catch (error) {
    console.error("Rename error:", error);
    res.status(500).json({ error: "Rename failed" });
  }
};

export const handleTagFile: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;
    const { tags } = req.body;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (!Array.isArray(tags)) return res.status(400).json({ error: "tags must be an array" });
    if (tags.length > 10) return res.status(400).json({ error: "Maximum 10 tags allowed" });

    const TAG_RE = /^[a-zA-Z0-9 _-]+$/;
    for (const tag of tags) {
      if (typeof tag !== "string" || tag.trim() === "") {
        return res.status(400).json({ error: "Tags must be non-empty strings" });
      }
      if (tag.length > 30) {
        return res.status(400).json({ error: `Tag "${tag}" exceeds 30 characters` });
      }
      if (!TAG_RE.test(tag)) {
        return res.status(400).json({
          error: `Tag "${tag}" contains invalid characters. Only letters, numbers, spaces, hyphens, and underscores are allowed.`,
        });
      }
    }

    const result = await query(
      "UPDATE files SET tags = $1::jsonb WHERE id = $2 AND owner_id = $3 RETURNING id, tags",
      [JSON.stringify(tags), fileId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "File not found" });

    res.json({ file: result.rows[0] });
  } catch (error) {
    console.error("Tag error:", error);
    res.status(500).json({ error: "Tag failed" });
  }
};

export const handleGetFileDetails: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await query(
      `SELECT f.id, f.filename, f.filetype, f.size, f.upload_date, f.tags 
       FROM files f
       LEFT JOIN shared_items s ON (s.file_id = f.id AND s.shared_with_user_id = $2)
       WHERE f.id = $1 AND (f.owner_id = $2 OR s.id IS NOT NULL)`,
      [fileId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "File not found" });

    res.setHeader("Cache-Control", "private, max-age=300");
    res.json({ file: result.rows[0] });
  } catch (error) {
    console.error("Get details error:", error);
    res.status(500).json({ error: "Failed to get file details" });
  }
};

export const handleRestoreFile: RequestHandler = async (req, res) => {
  const client = await getClient();
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    await client.query("BEGIN");

    const result = await client.query(
      "SELECT files.id FROM files JOIN trash ON files.id = trash.file_id WHERE files.id = $1 AND files.owner_id = $2",
      [fileId, userId]
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "File not found in trash" });
    }

    await client.query("DELETE FROM trash WHERE file_id = $1", [fileId]);
    await client.query("COMMIT");

    res.json({ success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Restore error:", error);
    res.status(500).json({ error: "Restore failed" });
  } finally {
    client.release();
  }
};

// ─── Folder handlers ──────────────────────────────────────────────────────────

const folderNameSchema = z
  .string()
  .min(1, "Folder name cannot be empty")
  .max(100, "Folder name must be 100 characters or fewer");

export const handleCreateFolder: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const parsed = folderNameSchema.safeParse(req.body.name);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0].message });

    const parentId = req.body.parent_id ?? null;

    if (parentId !== null) {
      const parent = await query(
        "SELECT id FROM folders WHERE id = $1 AND owner_id = $2",
        [parentId, userId]
      );
      if (parent.rows.length === 0) return res.status(404).json({ error: "Parent folder not found" });
    }

    const result = await query(
      `INSERT INTO folders (name, owner_id, parent_id)
       VALUES ($1, $2, $3)
       RETURNING id, name, owner_id, parent_id, created_at`,
      [parsed.data, userId, parentId]
    );

    res.status(201).json({ folder: result.rows[0] });
  } catch (error) {
    console.error("Create folder error:", error);
    res.status(500).json({ error: "Failed to create folder" });
  }
};

export const handleListFolders: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const parentId = req.query.parent_id;
    const result =
      parentId === undefined || parentId === "null" || parentId === ""
        ? await query(
            `SELECT id, name, owner_id, parent_id, created_at
             FROM folders WHERE owner_id = $1 AND parent_id IS NULL
             ORDER BY name ASC`,
            [userId]
          )
        : await query(
            `SELECT id, name, owner_id, parent_id, created_at
             FROM folders WHERE owner_id = $1 AND parent_id = $2
             ORDER BY name ASC`,
            [userId, parentId]
          );

    res.json({ folders: result.rows });
  } catch (error) {
    console.error("List folders error:", error);
    res.status(500).json({ error: "Failed to list folders" });
  }
};

export const handleDeleteFolder: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const folderId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const folder = await query(
      "SELECT id FROM folders WHERE id = $1 AND owner_id = $2",
      [folderId, userId]
    );
    if (folder.rows.length === 0) return res.status(404).json({ error: "Folder not found" });

    const fileCount = await query("SELECT COUNT(*) FROM files WHERE folder_id = $1", [folderId]);
    if (parseInt(fileCount.rows[0].count, 10) > 0) {
      return res.status(400).json({ error: "Cannot delete a folder that contains files. Move or delete the files first." });
    }

    const subfolderCount = await query("SELECT COUNT(*) FROM folders WHERE parent_id = $1", [folderId]);
    if (parseInt(subfolderCount.rows[0].count, 10) > 0) {
      return res.status(400).json({ error: "Cannot delete a folder that contains subfolders. Remove them first." });
    }

    await query("DELETE FROM folders WHERE id = $1", [folderId]);
    res.json({ success: true });
  } catch (error) {
    console.error("Delete folder error:", error);
    res.status(500).json({ error: "Failed to delete folder" });
  }
};

export const handleRenameFolder: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const folderId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const parsed = folderNameSchema.safeParse(req.body.name);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0].message });

    const result = await query(
      `UPDATE folders SET name = $1
       WHERE id = $2 AND owner_id = $3
       RETURNING id, name, owner_id, parent_id, created_at`,
      [parsed.data, folderId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "Folder not found" });

    res.json({ folder: result.rows[0] });
  } catch (error) {
    console.error("Rename folder error:", error);
    res.status(500).json({ error: "Failed to rename folder" });
  }
};

export const handleMoveFile: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const targetFolderId = req.body.folder_id ?? null;

    if (targetFolderId !== null) {
      const folder = await query(
        "SELECT id FROM folders WHERE id = $1 AND owner_id = $2",
        [targetFolderId, userId]
      );
      if (folder.rows.length === 0) return res.status(404).json({ error: "Target folder not found" });
    }

    const result = await query(
      `UPDATE files SET folder_id = $1
       WHERE id = $2 AND owner_id = $3
       RETURNING id, filename, folder_id`,
      [targetFolderId, fileId, userId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: "File not found" });

    res.json({ file: result.rows[0] });
  } catch (error) {
    console.error("Move file error:", error);
    res.status(500).json({ error: "Failed to move file" });
  }
};

export const handleGetStorageStats: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await query(
      `SELECT
        COUNT(*)::int                                                              AS total_files,
        COALESCE(SUM(size), 0)::bigint                                            AS total_bytes,
        COUNT(*) FILTER (WHERE id IN (SELECT file_id FROM trash))::int            AS trash_files,
        COALESCE(SUM(size) FILTER (WHERE id IN (SELECT file_id FROM trash)), 0)::bigint AS trash_bytes
       FROM files
       WHERE owner_id = $1`,
      [userId]
    );

    const row = result.rows[0];
    res.setHeader("Cache-Control", "private, max-age=60");
    res.json({
      total_files: row.total_files,
      total_bytes: Number(row.total_bytes),
      trash_files: row.trash_files,
      trash_bytes: Number(row.trash_bytes),
    });
  } catch (error) {
    console.error("Get storage stats error:", error);
    res.status(500).json({ error: "Failed to get storage stats" });
  }
};
