import { RequestHandler } from "express";
import { query } from "../db.js";
import { z } from "zod";
import { reMatchUserFiles } from "./files.js";

const requestSchema = z.object({
  target_email: z.string().email(),
});

const acceptSchema = z.object({
  connection_id: z.number().int().positive(),
});

// GET /api/connections
export const handleListConnections: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    
    const result = await query(
      `SELECT c.id, c.status, c.created_at, 
              u.id as partner_id, u.email as partner_email
       FROM connections c
       JOIN users u ON (u.id = c.user1_id OR u.id = c.user2_id) AND u.id != $1
       WHERE c.user1_id = $1 OR c.user2_id = $1`,
      [userId]
    );

    res.json(result.rows.map(row => ({
      id: row.id,
      status: row.status,
      created_at: row.created_at,
      partner: {
        id: row.partner_id,
        email: row.partner_email
      }
    })));
  } catch (error) {
    console.error("List connections error:", error);
    res.status(500).json({ error: "Failed to list connections" });
  }
};

// POST /api/connections/request
export const handleRequestConnection: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    const { target_email } = requestSchema.parse(req.body);

    // Ensure target exists
    const targetCheck = await query("SELECT id FROM users WHERE email = $1", [target_email]);
    if (targetCheck.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const target_user_id = targetCheck.rows[0].id;

    if (userId === target_user_id) {
      return res.status(400).json({ error: "Cannot connect with yourself" });
    }

    const user1 = Math.min(userId, target_user_id);
    const user2 = Math.max(userId, target_user_id);

    const result = await query(
      `INSERT INTO connections (user1_id, user2_id, requester_id, recipient_id, status)
       VALUES ($1, $2, $3, $4, 'pending')
       ON CONFLICT (user1_id, user2_id) DO NOTHING
       RETURNING id, status`,
      [user1, user2, userId, target_user_id]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: "Connection request already exists" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    console.error("Request connection error:", error);
    res.status(500).json({ error: "Failed to send connection request" });
  }
};

// POST /api/connections/accept
export const handleAcceptConnection: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    const { connection_id } = acceptSchema.parse(req.body);

    const conn = await query(
      `SELECT * FROM connections WHERE id = $1 AND recipient_id = $2`,
      [connection_id, userId]
    );

    if (conn.rows.length === 0) {
      return res.status(404).json({ error: "Connection not found or unauthorized" });
    }

    if (conn.rows[0].status === 'accepted') {
      return res.status(400).json({ error: "Connection already accepted" });
    }

    await query(`UPDATE connections SET status = 'accepted' WHERE id = $1`, [connection_id]);

    res.json({ success: true, message: "Connection accepted" });
    
    // Trigger async job to scan existing file_tags and generate suggestions
    const user1Id = conn.rows[0].user1_id;
    const user2Id = conn.rows[0].user2_id;
    reMatchUserFiles(user1Id, user2Id).catch(console.error);
    reMatchUserFiles(user2Id, user1Id).catch(console.error);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    console.error("Accept connection error:", error);
    res.status(500).json({ error: "Failed to accept connection" });
  }
};

// DELETE /api/connections/:id (Reject or Remove)
export const handleDeleteConnection: RequestHandler = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    const connectionId = parseInt(req.params.id, 10);

    if (isNaN(connectionId)) {
      return res.status(400).json({ error: "Invalid connection ID" });
    }

    const conn = await query(
      `SELECT id FROM connections WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)`,
      [connectionId, userId]
    );

    if (conn.rows.length === 0) {
      return res.status(404).json({ error: "Connection not found or unauthorized" });
    }

    await query(`DELETE FROM connections WHERE id = $1`, [connectionId]);
    // The shared_items has ON DELETE CASCADE for connection_id, so it automatically cleans up shared_items.

    res.json({ success: true, message: "Connection removed" });
  } catch (error) {
    console.error("Delete connection error:", error);
    res.status(500).json({ error: "Failed to delete connection" });
  }
};
