import { RequestHandler } from "express";
import crypto from "crypto";
import { query } from "../db.js";
import { getPresignedUrl, downloadFileStream } from "../storage.js";
import { createDecryptStream } from "../lib/encryption.js";
import { Readable } from "stream";
import { pipeline } from "stream/promises";

function buildShareUrl(token: string): string {
  const base = process.env.PUBLIC_BASE_URL?.replace(/\/$/, "") ?? "";
  return `${base}/api/public/${token}`;
}

// ── handleCreateShareLink ─────────────────────────────────────────────────────

export const handleCreateShareLink: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const fileResult = await query(
      "SELECT id FROM files WHERE id = $1 AND owner_id = $2",
      [fileId, userId]
    );
    if (fileResult.rows.length === 0) {
      return res.status(404).json({ error: "File not found" });
    }

    let expiresAt: Date | null = null;
    const rawHours = req.body.expires_in_hours;
    if (rawHours !== null && rawHours !== undefined) {
      const hours = Math.min(720, Math.max(1, parseInt(rawHours, 10) || 24));
      expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
    } else {
      expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    }

    const maxDownloads: number | null =
      req.body.max_downloads != null ? parseInt(req.body.max_downloads, 10) || null : null;

    const token = crypto.randomBytes(32).toString("hex");
    const result = await query(
      `INSERT INTO share_links (file_id, token, created_by, expires_at, max_downloads)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, token, expires_at`,
      [fileId, token, userId, expiresAt, maxDownloads]
    );

    const link = result.rows[0];
    res.status(201).json({
      token: link.token,
      url: buildShareUrl(link.token),
      expires_at: link.expires_at ? link.expires_at.toISOString() : null,
    });
  } catch (error) {
    console.error("Create share link error:", error);
    res.status(500).json({ error: "Failed to create share link" });
  }
};

// ── handleGetShareLinks ───────────────────────────────────────────────────────

export const handleGetShareLinks: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const fileId = req.params.id;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const fileResult = await query(
      "SELECT id FROM files WHERE id = $1 AND owner_id = $2",
      [fileId, userId]
    );
    if (fileResult.rows.length === 0) {
      return res.status(404).json({ error: "File not found" });
    }

    const result = await query(
      `SELECT id, file_id, token, expires_at, max_downloads, download_count, created_at
       FROM share_links
       WHERE file_id = $1
       ORDER BY created_at DESC`,
      [fileId]
    );

    res.json({ links: result.rows });
  } catch (error) {
    console.error("Get share links error:", error);
    res.status(500).json({ error: "Failed to get share links" });
  }
};

// ── handleRevokeShareLink ─────────────────────────────────────────────────────

export const handleRevokeShareLink: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    const token = req.params.token;

    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await query(
      `DELETE FROM share_links
       USING files
       WHERE share_links.token = $1
         AND share_links.file_id = files.id
         AND files.owner_id = $2
       RETURNING share_links.id`,
      [token, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Share link not found" });
    }

    res.json({ success: true });
  } catch (error) {
    console.error("Revoke share link error:", error);
    res.status(500).json({ error: "Failed to revoke share link" });
  }
};

// ── handlePublicDownload ──────────────────────────────────────────────────────

export const handlePublicDownload: RequestHandler = async (req, res) => {
  try {
    const token = req.params.token;

    const result = await query(
      `UPDATE share_links sl
       SET download_count = download_count + 1
       FROM files f
       WHERE sl.file_id = f.id
         AND sl.token = $1
         AND (sl.expires_at IS NULL OR sl.expires_at > NOW())
         AND (sl.max_downloads IS NULL OR sl.download_count < sl.max_downloads)
       RETURNING sl.id, sl.download_count, sl.max_downloads,
              f.path AS file_path, f.filename, f.filetype, f.size,
              f.is_encrypted, f.data_iv, f.data_tag, f.encrypted_dek,
              f.dek_iv, f.dek_tag, f.key_version`,
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Link not found or expired" });
    }

    const link = result.rows[0];

    // ── Encrypted files: decrypt server-side with streaming ──
    if (link.is_encrypted) {
      const encryptedWebStream = await downloadFileStream(link.file_path);
      const encryptedStream = Readable.fromWeb(encryptedWebStream as any);

      let decryptStream: any;
      try {
        decryptStream = await createDecryptStream({
          dataIv: link.data_iv,
          dataTag: link.data_tag,
          encryptedDek: link.encrypted_dek,
          dekIv: link.dek_iv,
          dekTag: link.dek_tag,
          keyVersion: link.key_version,
        }, { linkId: link.id, token });
      } catch (err) {
        console.error("Public download decryption stream init error");
        return res.status(500).json({ error: "File decryption failed" });
      }

      res.setHeader("Content-Type", link.filetype);
      res.setHeader("Content-Length", link.size);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(link.filename)}"`
      );

      try {
        await pipeline(encryptedStream, decryptStream, res);
        return;
      } catch (err: any) {
        console.error("Public streaming decryption error:", err.message);
        if (!res.headersSent) {
          return res.status(500).json({ error: "Decryption stream failed" });
        }
        return;
      }
    }

    // Legacy unencrypted files
    const url = await getPresignedUrl(link.file_path, link.filename);
    res.redirect(302, url);
  } catch (error) {
    console.error("Public download error:", error);
    res.status(500).json({ error: "Download failed" });
  }
};
