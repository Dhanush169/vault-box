import { RequestHandler } from "express";
import { query } from "../db.js";
import { getPresignedUrl, getPresignedViewUrl, downloadFileStream } from "../storage.js";
import { isTokenBlacklisted, verifyAccessToken } from "../auth.js";
import { createDecryptStream } from "../lib/encryption.js";
import { Readable } from "stream";
import { pipeline } from "stream/promises";

// ── Admin Middleware ──────────────────────────────────────────────────────────

export const adminMiddleware: RequestHandler = async (req, res, next) => {
  const tokenStr = req.headers.authorization?.split(" ")[1];
  if (!tokenStr) return res.status(401).json({ error: "No token provided" });

  const payload = verifyAccessToken(tokenStr);
  if (!payload) return res.status(401).json({ error: "Invalid token" });
  if (await isTokenBlacklisted(payload.jti)) {
    return res.status(401).json({ error: "Token has been revoked" });
  }

  const result = await query(
    "SELECT is_admin FROM users WHERE id = $1",
    [payload.userId]
  );

  if (result.rows.length === 0 || !result.rows[0].is_admin) {
    return res.status(403).json({ error: "Admin access required" });
  }

  req.userId = payload.userId;
  req.email = payload.email;
  req.tokenJti = payload.jti;
  next();
};

// ── GET /api/admin/stats ──────────────────────────────────────────────────────

export const handleAdminStats: RequestHandler = async (_req, res) => {
  try {
    const [usersResult, filesResult, storageResult, verifiedResult, recentResult] = await Promise.all([
      query("SELECT COUNT(*) as total FROM users"),
      query("SELECT COUNT(*) as total FROM files WHERE id NOT IN (SELECT file_id FROM trash)"),
      query("SELECT COALESCE(SUM(size), 0) as total FROM files WHERE id NOT IN (SELECT file_id FROM trash)"),
      query("SELECT COUNT(*) as total FROM users WHERE email_verified = TRUE"),
      query("SELECT id, email, email_verified, is_admin, created_at FROM users ORDER BY created_at DESC LIMIT 5"),
    ]);

    res.json({
      totalUsers: parseInt(usersResult.rows[0].total),
      totalFiles: parseInt(filesResult.rows[0].total),
      totalStorage: parseInt(storageResult.rows[0].total),
      verifiedUsers: parseInt(verifiedResult.rows[0].total),
      recentUsers: recentResult.rows,
    });
  } catch (error) {
    console.error("Admin stats error:", error);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
};

// ── GET /api/admin/users ──────────────────────────────────────────────────────

export const handleAdminListUsers: RequestHandler = async (req, res) => {
  try {
    const search = (req.query.search as string || "").trim().toLowerCase();

    let sql = `
      SELECT
        u.id, u.email, u.email_verified, u.is_admin, u.created_at,
        COUNT(DISTINCT f.id) FILTER (WHERE f.id NOT IN (SELECT file_id FROM trash)) as file_count,
        COALESCE(SUM(f.size) FILTER (WHERE f.id NOT IN (SELECT file_id FROM trash)), 0) as storage_used
      FROM users u
      LEFT JOIN files f ON f.owner_id = u.id
    `;
    const params: any[] = [];

    if (search) {
      sql += ` WHERE LOWER(u.email) LIKE $1`;
      params.push(`%${search}%`);
    }

    sql += ` GROUP BY u.id ORDER BY u.created_at DESC`;

    const result = await query(sql, params);
    res.json(result.rows.map(r => ({
      ...r,
      file_count: parseInt(r.file_count),
      storage_used: parseInt(r.storage_used),
    })));
  } catch (error) {
    console.error("Admin list users error:", error);
    res.status(500).json({ error: "Failed to fetch users" });
  }
};

// ── PUT /api/admin/users/:id/verify ───────────────────────────────────────────

export const handleAdminToggleVerify: RequestHandler = async (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const result = await query(
      "UPDATE users SET email_verified = NOT email_verified WHERE id = $1 RETURNING id, email, email_verified",
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error("Admin toggle verify error:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
};

// ── PUT /api/admin/users/:id/admin ────────────────────────────────────────────

export const handleAdminToggleAdmin: RequestHandler = async (req, res) => {
  try {
    const userId = parseInt(req.params.id);

    // Prevent removing own admin
    if (userId === req.userId) {
      return res.status(400).json({ error: "Cannot remove your own admin access" });
    }

    const result = await query(
      "UPDATE users SET is_admin = NOT is_admin WHERE id = $1 RETURNING id, email, is_admin",
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error("Admin toggle admin error:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
};

// ── DELETE /api/admin/users/:id ───────────────────────────────────────────────

export const handleAdminDeleteUser: RequestHandler = async (req, res) => {
  try {
    const userId = parseInt(req.params.id);

    // Prevent self-deletion
    if (userId === req.userId) {
      return res.status(400).json({ error: "Cannot delete your own account" });
    }

    // Delete cascade handles files, folders, shares, verifications, resets
    const result = await query(
      "DELETE FROM users WHERE id = $1 RETURNING id, email",
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    console.log(`Admin deleted user: ${result.rows[0].email}`);
    res.json({ success: true, deleted: result.rows[0] });
  } catch (error) {
    console.error("Admin delete user error:", error);
    res.status(500).json({ error: "Failed to delete user" });
  }
};

// ── GET /api/admin/files ──────────────────────────────────────────────────────

export const handleAdminListFiles: RequestHandler = async (req, res) => {
  try {
    const search = (req.query.search as string || "").trim().toLowerCase();

    let sql = `
      SELECT f.id, f.filename, f.filetype, f.size, f.upload_date, f.created_at,
             u.email as owner_email, u.id as owner_id,
             CASE WHEN t.id IS NOT NULL THEN TRUE ELSE FALSE END as in_trash
      FROM files f
      JOIN users u ON u.id = f.owner_id
      LEFT JOIN trash t ON t.file_id = f.id
    `;
    const params: any[] = [];

    if (search) {
      sql += ` WHERE LOWER(f.filename) LIKE $1 OR LOWER(u.email) LIKE $1`;
      params.push(`%${search}%`);
    }

    sql += ` ORDER BY f.created_at DESC LIMIT 100`;

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (error) {
    console.error("Admin list files error:", error);
    res.status(500).json({ error: "Failed to fetch files" });
  }
};

// ── DELETE /api/admin/files/:id ───────────────────────────────────────────────

export const handleAdminDeleteFile: RequestHandler = async (req, res) => {
  try {
    const fileId = parseInt(req.params.id);

    // Remove from trash first (if in trash)
    await query("DELETE FROM trash WHERE file_id = $1", [fileId]);
    // Remove share links
    await query("DELETE FROM share_links WHERE file_id = $1", [fileId]);

    const result = await query(
      "DELETE FROM files WHERE id = $1 RETURNING id, filename",
      [fileId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "File not found" });
    }

    console.log(`Admin deleted file: ${result.rows[0].filename}`);
    res.json({ success: true, deleted: result.rows[0] });
  } catch (error) {
    console.error("Admin delete file error:", error);
    res.status(500).json({ error: "Failed to delete file" });
  }
};

// ── GET /api/admin/files/:id/download ────────────────────────────────────────

export const handleAdminDownloadFile: RequestHandler = async (req, res) => {
  try {
    const fileId = parseInt(req.params.id);
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    const { view } = req.query;

    const result = await query(
      `SELECT id, filename, path, filetype, size, is_encrypted,
              data_iv, data_tag, encrypted_dek, dek_iv, dek_tag, key_version
       FROM files WHERE id = $1`,
      [fileId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "File not found" });
    }

    const file = result.rows[0];

    // Encrypted files: decrypt server-side with streaming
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
        }, { fileId, adminId: userId });
      } catch (err) {
        console.error("Admin decryption stream init error for file", fileId);
        return res.status(500).json({ error: "File decryption failed" });
      }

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

      try {
        await pipeline(encryptedStream, decryptStream, res);
        return;
      } catch (err: any) {
        console.error("Admin streaming decryption error:", err.message);
        if (!res.headersSent) {
          return res.status(500).json({ error: "Decryption stream failed" });
        }
        return;
      }
    }

    // Legacy unencrypted files
    const url =
      view === "inline"
        ? await getPresignedViewUrl(file.path, file.filetype)
        : await getPresignedUrl(file.path, file.filename);

    res.redirect(302, url);
  } catch (error) {
    console.error("Admin download file error:", error);
    res.status(500).json({ error: "Download failed" });
  }
};
