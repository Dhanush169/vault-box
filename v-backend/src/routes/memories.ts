import { RequestHandler } from "express";
import { query } from "../db.js";
import { z } from "zod";
import { downloadFileStream } from "../storage.js";
import { createDecryptStream } from "../lib/encryption.js";
import { Readable } from "stream";
import { processImageForFaces } from "../lib/faceRecognition.js";
import { reMatchUserFiles } from "./files.js";

const shareSchema = z.object({
  file_ids: z.array(z.number().int().positive()),
  target_user_ids: z.array(z.number().int().positive())
});

const revokeSchema = z.object({
  file_id: z.number().int().positive(),
  target_user_id: z.number().int().positive()
});

// POST /api/memories/share
export const handleShareMemories: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    const { file_ids, target_user_ids } = shareSchema.parse(req.body);

    if (file_ids.length === 0 || target_user_ids.length === 0) {
      return res.status(400).json({ error: "No files or targets provided" });
    }

    // Security: ensure the user actually owns all the provided files
    const ownedCheck = await query(
      `SELECT id FROM files WHERE owner_id = $1 AND id = ANY($2::int[])`,
      [userId, file_ids]
    );

    if (ownedCheck.rows.length !== file_ids.length) {
      return res.status(403).json({ error: "One or more files not owned by you" });
    }

    // Perform bulk insertion mapping each file to each target connection independently
    for (const target_id of target_user_ids) {
      // Find the active connection
      const connCheck = await query(
        `SELECT id FROM connections 
         WHERE status = 'accepted' AND ( 
           (user1_id = $1 AND user2_id = $2) OR 
           (user1_id = $2 AND user2_id = $1)
         )`,
        [userId, target_id]
      );

      if (connCheck.rows.length === 0) {
        continue; // Skip invalid or pending targets
      }
      
      const connection_id = connCheck.rows[0].id;

      for (const file_id of file_ids) {
        // Upsert into shared_items mapping
        await query(
          `INSERT INTO shared_items (file_id, owner_id, shared_with_user_id, connection_id, category, permission, shared_type)
           VALUES ($1, $2, $3, $4, 'shared', 'view', 'manual')
           ON CONFLICT (file_id, shared_with_user_id) DO NOTHING`,
          [file_id, userId, target_id, connection_id]
        );

        // Audit log constraint
        await query(
          `INSERT INTO share_consents (file_id, owner_id, shared_with, method)
           VALUES ($1, $2, $3, 'manual')`,
          [file_id, userId, target_id]
        );
      }
    }

    res.json({ success: true, message: "Memories shared successfully" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    console.error("Share error:", error);
    res.status(500).json({ error: "Failed to share memories" });
  }
};

// DELETE /api/memories/revoke
export const handleRevokeMemory: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    const { file_id, target_user_id } = revokeSchema.parse(req.body);

    const result = await query(
      `DELETE FROM shared_items 
       WHERE file_id = $1 AND (
         (owner_id = $2 AND shared_with_user_id = $3) OR
         (owner_id = $3 AND shared_with_user_id = $2)
       )`,
      [file_id, userId, target_user_id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Share mapping not found" });
    }

    res.json({ success: true, message: "Share revoked gracefully" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    console.error("Revoke error:", error);
    res.status(500).json({ error: "Failed to revoke memory share" });
  }
};

// GET /api/memories/shared-with-me
export const handleGetSharedWithMe: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    
    // Virtual access querying: list all files where shared_items specifies current user as target
    const result = await query(
      `SELECT f.id, f.filename, f.filetype, f.size, f.upload_date, u.email as owner_email, u.id as owner_id, s.permission
       FROM files f
       JOIN shared_items s ON f.id = s.file_id
       JOIN users u ON u.id = s.owner_id
       WHERE s.shared_with_user_id = $1
       ORDER BY f.upload_date DESC`,
      [userId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Get shared with me error:", error);
    res.status(500).json({ error: "Failed to retrieve shared memories" });
  }
};

// GET /api/memories/suggestions
export const handleGetSuggestions: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    
    // 1. Get connections
    const connectionsResult = await query(
      `SELECT c.id as connection_id, u.id as partner_id, u.email as partner_name
       FROM connections c
       JOIN users u ON (u.id = c.user1_id OR u.id = c.user2_id) AND u.id != $1
       WHERE (c.user1_id = $1 OR c.user2_id = $1) AND c.status = 'accepted'`,
      [userId]
    );

    const suggestions = [];
    console.log(`[Suggestions] Processing for user ${userId}, found ${connectionsResult.rows.length} connections.`);

    for (const row of connectionsResult.rows) {
      const partnerId = row.partner_id;
      console.log(`[Suggestions] Checking partner ${partnerId} (${row.partner_name})`);


      const fileTagsRes = await query(
        `SELECT f.id as file_id, f.filename,
                MAX(CASE WHEN ft.user_id = $1 THEN 1 ELSE 0 END) as has_you,
                MAX(CASE WHEN ft.user_id = $2 THEN 1 ELSE 0 END) as has_them
         FROM files f
         JOIN file_tags ft ON ft.file_id = f.id
         WHERE f.owner_id = $1 AND ft.user_id IN ($1, $2)
         AND f.id NOT IN (SELECT file_id FROM trash)
         GROUP BY f.id, f.filename
         HAVING MAX(CASE WHEN ft.user_id = $1 THEN 1 ELSE 0 END) = 1 
             OR MAX(CASE WHEN ft.user_id = $2 THEN 1 ELSE 0 END) = 1`,
        [userId, partnerId]
      );

      const shared: any[] = [];
      const personal_you: any[] = [];
      const personal_them: any[] = [];

      for (const fRow of fileTagsRes.rows) {
         const payload = { file_id: fRow.file_id, filename: fRow.filename };
         if (fRow.has_you === 1 && fRow.has_them === 1) shared.push(payload);
         else if (fRow.has_you === 1 && fRow.has_them === 0) personal_you.push(payload);
         else if (fRow.has_you === 0 && fRow.has_them === 1) personal_them.push(payload);
      }
      
      console.log(`[Suggestions] Partner ${partnerId}: ${shared.length} shared, ${personal_them.length} partner-only, ${personal_you.length} user-only.`);


      suggestions.push({
        connection_id: row.connection_id,
        partner: { id: row.partner_id, name: row.partner_name },
        shared,
        personal_you,
        personal_them
      });
    }

    res.json(suggestions);
  } catch (error) {
    console.error("Suggestions error:", error);
    res.status(500).json({ error: "Failed to process AI suggestions" });
  }
};

// POST /api/memories/scan-all
export const handleScanAll: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    // Find files without cached descriptors
    const filesToScan = await query(
      `SELECT f.id, f.path, f.filetype, f.size, f.is_encrypted,
              f.data_iv, f.data_tag, f.encrypted_dek, f.dek_iv, f.dek_tag, f.key_version
       FROM files f
       WHERE f.owner_id = $1 AND f.filetype LIKE 'image/%'
       AND f.id NOT IN (SELECT file_id FROM face_descriptors)`,
      [userId]
    );

    res.json({ 
      success: true, 
      message: `Started scanning ${filesToScan.rows.length} files. Suggestions will update soon.`,
      count: filesToScan.rows.length
    });

    // Run the scan in background to avoid timeout
    (async () => {
      console.log(`[AI Scanner] Starting full scan for user ${userId} (${filesToScan.rows.length} files)`);
      let processed = 0;
      for (const file of filesToScan.rows) {
        try {
          // Download and Decrypt
          const encryptedWebStream = await downloadFileStream(file.path);
          const encryptedStream = Readable.fromWeb(encryptedWebStream as any);
          const decryptStream = await createDecryptStream({
            dataIv: file.data_iv,
            dataTag: file.data_tag,
            encryptedDek: file.encrypted_dek,
            dekIv: file.dek_iv,
            dekTag: file.dek_tag,
            keyVersion: file.key_version,
          }, { fileId: file.id, userId });

          const chunks: Buffer[] = [];
          for await (const chunk of encryptedStream.pipe(decryptStream)) {
            chunks.push(chunk);
          }
          const fullBuffer = Buffer.concat(chunks);

          // Detect
          const descriptors = await processImageForFaces(fullBuffer);
          fullBuffer.fill(0); // Security

          // Cache
          for (const desc of descriptors) {
            await query(
              `INSERT INTO face_descriptors (file_id, descriptor) VALUES ($1, $2::jsonb)`,
              [file.id, JSON.stringify(Array.from(desc))]
            );
          }
          processed++;
          if (processed % 10 === 0) console.log(`[AI Scanner] User ${userId}: ${processed}/${filesToScan.rows.length} processed.`);
        } catch (err) {
          console.error(`[AI Scanner] Error processing file ${file.id}:`, err);
        }
      }
      
      // Finally, trigger re-matching to update file_tags
      console.log(`[AI Scanner] Scan complete for user ${userId}. Triggering re-match.`);
      await reMatchUserFiles(userId);
    })().catch(console.error);

  } catch (error) {
    console.error("Scan all error:", error);
    res.status(500).json({ error: "Failed to initiate AI scan" });
  }
};
