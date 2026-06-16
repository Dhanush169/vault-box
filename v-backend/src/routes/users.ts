














import { RequestHandler } from "express";
import { query } from "../db.js";
import { uploadFile, downloadFileStream } from "../storage.js";
import { Readable } from "stream";
import { processImageForFaces } from "../lib/faceRecognition.js";
import { reMatchUserFiles } from "./files.js";

// MAX 2MB
const MAX_PROFILE_PHOTO_SIZE = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const handleUploadProfilePhoto: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const file = req.file;
    if (!file) return res.status(400).json({ error: "No image provided" });

    // Validate size
    if (file.size > MAX_PROFILE_PHOTO_SIZE) {
      return res.status(400).json({ error: "Image exceeds 2MB limit" });
    }

    // Validate type
    if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      return res.status(400).json({ error: "Only JPEG, PNG, and WebP are allowed" });
    }

    // ── AI Face Recognition Integration ──
    const descriptors = await processImageForFaces(file.buffer);
    if (descriptors.length === 0) {
      return res.status(400).json({ error: "No face detected in the image. Profile photos need exactly one clear face for AI suggestions." });
    }
    if (descriptors.length > 1) {
      return res.status(400).json({ error: "Multiple faces detected. Please upload a clear photo of just yourself." });
    }

    const embedding = Array.from(descriptors[0]);
    await query(
      `INSERT INTO face_embeddings (user_id, embedding) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET embedding = $2::jsonb, updated_at = NOW()`,
      [userId, JSON.stringify(embedding)]
    );

    // ── Storage Integration ──
    // Since sharp failed to install, we will store the raw format but normalize the filename key
    // so it always overwrites the previous profile photo
    const storageKey = `profile_photos/${userId}`;
    await uploadFile(storageKey, file.buffer, file.mimetype, true);

    // Wipe buffer after everything is done to prevent memory leaks / forensics
    file.buffer.fill(0);

    res.json({ success: true, timestamp: Date.now() });

    // ── AI Tagging Rescan ──
    // We asynchronously rescan:
    // 1. My connections' files against my new face
    // 2. My own files against my new face
    (async () => {
      try {
        const conns = await query(
          `SELECT user1_id, user2_id FROM connections WHERE status = 'accepted' AND (user1_id = $1 OR user2_id = $1)`,
          [userId]
        );
        for (const row of conns.rows) {
          const partnerId = row.user1_id === userId ? row.user2_id : row.user1_id;
          await reMatchUserFiles(partnerId, userId).catch(console.error);
        }
        await reMatchUserFiles(userId, userId).catch(console.error);
      } catch (err) {
        console.error("Failed to sequence AI rescans:", err);
      }
    })();

  } catch (error) {
    console.error("Upload profile photo error:", error);
    res.status(500).json({ error: "Failed to upload profile photo" });
  }
};

export const handleGetProfilePhoto: RequestHandler = async (req, res) => {
  try {
    const targetUserId = parseInt(req.params.id, 10);
    const userId = req.userId;
    if (!userId || isNaN(targetUserId)) {
      return res.status(401).json({ error: "Unauthorized or invalid user ID" });
    }

    // Access Control: Must be the user themselves OR an accepted connection
    if (userId !== targetUserId) {
      const connCheck = await query(
        `SELECT id FROM connections 
         WHERE status = 'accepted' AND ( 
           (user1_id = $1 AND user2_id = $2) OR 
           (user1_id = $2 AND user2_id = $1)
         )`,
        [userId, targetUserId]
      );

      if (connCheck.rows.length === 0) {
        return res.status(403).json({ error: "You do not have permission to view this profile photo" });
      }
    }

    const storageKey = `profile_photos/${targetUserId}`;

    // Pipe the image to the client directly to avoid CORS issues with fetch() -> redirect
    const webStream = await downloadFileStream(storageKey);
    res.setHeader("Content-Type", "image/jpeg"); // We forced .jpg format naming but browser handles actual format
    res.setHeader("Cache-Control", "private, max-age=30");
    const nodeStream = Readable.fromWeb(webStream as any);
    nodeStream.pipe(res);
  } catch (error: any) {
    if (error.message?.toLowerCase().includes("not found")) {
      return res.status(404).json({ error: "Profile photo not found" });
    }
    console.error("Get profile photo error:", error);
    res.status(500).json({ error: "Failed to get profile photo" });
  }
};
