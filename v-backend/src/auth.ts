import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { RequestHandler } from "express";
import { query } from "./db.js";

const ACCESS_SECRET = process.env.JWT_SECRET;
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;

if (!ACCESS_SECRET) throw new Error("FATAL: JWT_SECRET environment variable is not set.");
if (!REFRESH_SECRET) throw new Error("FATAL: JWT_REFRESH_SECRET environment variable is not set.");

export interface TokenPayload {
  userId: number;
  email: string;
  jti: string;  // JWT ID — used for blacklisting
  exp?: number; // Standard JWT expiry (unix timestamp in seconds)
}

// ── Access Token (10 min) ─────────────────────────────────────────────────────

export const generateAccessToken = (userId: number, email: string): string => {
  const jti = crypto.randomUUID();
  return jwt.sign({ userId, email, jti }, ACCESS_SECRET, { expiresIn: "10m" });
};

/** @deprecated Use generateAccessToken instead */
export const generateToken = generateAccessToken;

export const verifyAccessToken = (token: string): TokenPayload | null => {
  try {
    return jwt.verify(token, ACCESS_SECRET) as TokenPayload;
  } catch {
    return null;
  }
};

/** @deprecated Use verifyAccessToken instead */
export const verifyToken = verifyAccessToken;

// ── Refresh Token (7 days) ────────────────────────────────────────────────────

/** Generates a secure random refresh token string (not a JWT) */
export const generateRefreshTokenString = (): string => {
  return crypto.randomBytes(64).toString("hex");
};

/** Stores the SHA-256 hash of the refresh token in the DB */
export const saveRefreshToken = async (
  userId: number,
  tokenString: string
): Promise<void> => {
  const hash = crypto.createHash("sha256").update(tokenString).digest("hex");
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [userId, hash]
  );
};

/** Returns userId if the refresh token is valid and not expired, else null */
export const validateRefreshToken = async (
  tokenString: string
): Promise<number | null> => {
  const hash = crypto.createHash("sha256").update(tokenString).digest("hex");
  const result = await query(
    `SELECT user_id FROM refresh_tokens
     WHERE token_hash = $1 AND expires_at > NOW()`,
    [hash]
  );
  return result.rows[0]?.user_id ?? null;
};

/** Deletes a single refresh token (on logout) */
export const deleteRefreshToken = async (tokenString: string): Promise<void> => {
  const hash = crypto.createHash("sha256").update(tokenString).digest("hex");
  await query("DELETE FROM refresh_tokens WHERE token_hash = $1", [hash]);
};

/** Deletes ALL refresh tokens for a user (global logout) */
export const deleteAllRefreshTokens = async (userId: number): Promise<void> => {
  await query("DELETE FROM refresh_tokens WHERE user_id = $1", [userId]);
};

// ── Token Blacklist ───────────────────────────────────────────────────────────

/** Blacklists an access token by its jti — it won't be accepted even before it expires */
export const blacklistToken = async (
  jti: string,
  expiresAt: Date
): Promise<void> => {
  await query(
    `INSERT INTO token_blacklist (jti, expires_at)
     VALUES ($1, $2)
     ON CONFLICT (jti) DO NOTHING`,
    [jti, expiresAt]
  );
};

export const isTokenBlacklisted = async (jti: string): Promise<boolean> => {
  const result = await query(
    "SELECT 1 FROM token_blacklist WHERE jti = $1 AND expires_at > NOW()",
    [jti]
  );
  return result.rows.length > 0;
};

// ── Password Helpers ──────────────────────────────────────────────────────────

export const hashPassword = async (password: string): Promise<string> => {
  return bcrypt.hash(password, 10);
};

export const comparePassword = async (
  password: string,
  hash: string
): Promise<boolean> => {
  return bcrypt.compare(password, hash);
};

// ── Express Request Extension ─────────────────────────────────────────────────

declare global {
  namespace Express {
    interface Request {
      userId?: number;
      email?: string;
      tokenJti?: string;
    }
  }
}

// ── Auth Middleware ───────────────────────────────────────────────────────────

export const authMiddleware: RequestHandler = async (req, res, next) => {
  const raw = req.headers.authorization?.split(" ")[1];

  if (!raw) {
    return res.status(401).json({ error: "No token provided" });
  }

  const payload = verifyAccessToken(raw);
  if (!payload) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  // Check token blacklist
  const blacklisted = await isTokenBlacklisted(payload.jti);
  if (blacklisted) {
    return res.status(401).json({ error: "Token has been revoked" });
  }

  req.userId = payload.userId;
  req.email = payload.email;
  req.tokenJti = payload.jti;
  next();
};
