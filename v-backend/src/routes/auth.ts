import { RequestHandler } from "express";
import crypto from "crypto";
import { query } from "../db.js";
import {
  hashPassword,
  comparePassword,
  generateAccessToken,
  generateRefreshTokenString,
  saveRefreshToken,
  validateRefreshToken,
  deleteRefreshToken,
  blacklistToken,
  verifyAccessToken,
} from "../auth.js";
import { sendVerificationEmail, sendPasswordResetEmail } from "../email.js";
import { z } from "zod";

const REFRESH_COOKIE = "refreshToken";

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
  path: "/",
};

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

// ── handleSignup ──────────────────────────────────────────────────────────────

export const handleSignup: RequestHandler = async (req, res) => {
  try {
    const { email, password } = signupSchema.parse(req.body);

    const existing = await query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: "User already exists" });
    }

    const hashedPassword = await hashPassword(password);
    const result = await query(
      "INSERT INTO users (email, password) VALUES ($1, $2) RETURNING id, email",
      [email, hashedPassword]
    );
    const user = result.rows[0];

    const verifyToken = crypto.randomBytes(32).toString("hex");
    await query(
      `INSERT INTO email_verifications (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '24 hours')`,
      [user.id, verifyToken]
    );

    let emailSent = false;
    try {
      await sendVerificationEmail(email, verifyToken);
      emailSent = true;
      console.log(`Verification email sent to ${email}`);
    } catch (err) {
      console.error("Verification email send failed:", err);
    }

    res.json({
      message: emailSent
        ? "Account created! Please check your email to verify your account."
        : "Account created! But we couldn't send the verification email. Use the resend option on the login page.",
      emailSent,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    console.error("Signup error:", error);
    res.status(500).json({ error: "Signup failed" });
  }
};

// ── handleResendVerification ──────────────────────────────────────────────────

export const handleResendVerification: RequestHandler = async (req, res) => {
  try {
    const email = (req.body?.email ?? "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ error: "Email is required" });
    }

    const result = await query(
      "SELECT id, email_verified FROM users WHERE email = $1",
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "No account found with this email" });
    }

    if (result.rows[0].email_verified) {
      return res.json({ message: "Your email is already verified. You can log in." });
    }

    const userId = result.rows[0].id;
    await query("DELETE FROM email_verifications WHERE user_id = $1", [userId]);

    const verifyToken = crypto.randomBytes(32).toString("hex");
    await query(
      `INSERT INTO email_verifications (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '24 hours')`,
      [userId, verifyToken]
    );

    try {
      await sendVerificationEmail(email, verifyToken);
      console.log(`Verification email resent to ${email}`);
      res.json({ success: true, message: "Verification email sent! Check your inbox." });
    } catch (emailErr: any) {
      console.error("Resend verification email failed:", emailErr);
      res.status(500).json({ error: "Failed to send verification email. Try again later." });
    }
  } catch (error) {
    console.error("Resend verification error:", error);
    res.status(500).json({ error: "Something went wrong" });
  }
};

// ── handleLogin ───────────────────────────────────────────────────────────────

export const handleLogin: RequestHandler = async (req, res) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const result = await query(
      "SELECT id, email, password, email_verified, is_admin FROM users WHERE email = $1",
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const user = result.rows[0];
    const isValid = await comparePassword(password, user.password);
    if (!isValid) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    if (!user.email_verified) {
      return res.status(403).json({
        error: "Please verify your email before logging in",
        unverified: true,
        email: user.email,
      });
    }

    // Issue access token (10 min) + refresh token (7 days)
    const accessToken = generateAccessToken(user.id, user.email);
    const refreshTokenString = generateRefreshTokenString();
    await saveRefreshToken(user.id, refreshTokenString);

    // Set refresh token as HttpOnly cookie — JS cannot touch it
    res.cookie(REFRESH_COOKIE, refreshTokenString, COOKIE_OPTS);

    res.json({
      token: accessToken,
      user: { id: user.id, email: user.email, email_verified: true, is_admin: user.is_admin },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    console.error("Login error:", error);
    res.status(500).json({ error: "Login failed" });
  }
};

// ── handleRefreshToken ────────────────────────────────────────────────────────

export const handleRefreshToken: RequestHandler = async (req, res) => {
  try {
    const refreshTokenString = req.cookies?.[REFRESH_COOKIE];

    if (!refreshTokenString) {
      return res.status(401).json({ error: "No refresh token" });
    }

    const userId = await validateRefreshToken(refreshTokenString);
    if (!userId) {
      res.clearCookie(REFRESH_COOKIE, { path: "/" });
      return res.status(401).json({ error: "Invalid or expired refresh token" });
    }

    // Fetch user
    const result = await query(
      "SELECT id, email, is_admin FROM users WHERE id = $1",
      [userId]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: "User not found" });
    }
    const user = result.rows[0];

    // Rotate: delete old refresh token, issue new one
    await deleteRefreshToken(refreshTokenString);
    const newRefreshTokenString = generateRefreshTokenString();
    await saveRefreshToken(userId, newRefreshTokenString);

    const newAccessToken = generateAccessToken(user.id, user.email);

    res.cookie(REFRESH_COOKIE, newRefreshTokenString, COOKIE_OPTS);
    res.json({
      token: newAccessToken,
      user: { id: user.id, email: user.email, is_admin: user.is_admin },
    });
  } catch (error) {
    console.error("Refresh error:", error);
    res.status(500).json({ error: "Token refresh failed" });
  }
};

// ── handleLogout ──────────────────────────────────────────────────────────────

export const handleLogout: RequestHandler = async (req, res) => {
  try {
    // 1. Blacklist the current access token so it can't be reused
    const authHeader = req.headers.authorization?.split(" ")[1];
    if (authHeader) {
      const payload = verifyAccessToken(authHeader);
      if (payload?.jti) {
        const expiresAt = new Date(payload.exp! * 1000);
        await blacklistToken(payload.jti, expiresAt);
      }
    }

    // 2. Delete the refresh token from DB
    const refreshTokenString = req.cookies?.[REFRESH_COOKIE];
    if (refreshTokenString) {
      await deleteRefreshToken(refreshTokenString);
    }

    // 3. Clear the cookie
    res.clearCookie(REFRESH_COOKIE, { path: "/" });

    res.json({ success: true });
  } catch (error) {
    console.error("Logout error:", error);
    // Always clear cookie even on error
    res.clearCookie(REFRESH_COOKIE, { path: "/" });
    res.json({ success: true });
  }
};

// ── handleVerifyEmail ─────────────────────────────────────────────────────────

export const handleVerifyEmail: RequestHandler = async (req, res) => {
  try {
    const token = req.query.token as string;
    if (!token) {
      return res.status(400).json({ error: "Missing token" });
    }

    const result = await query(
      `SELECT user_id FROM email_verifications
       WHERE token = $1 AND expires_at > NOW()`,
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: "Invalid or expired verification link" });
    }

    const { user_id } = result.rows[0];
    await query("UPDATE users SET email_verified = TRUE WHERE id = $1", [user_id]);
    await query("DELETE FROM email_verifications WHERE token = $1", [token]);

    res.json({ success: true });
  } catch (error) {
    console.error("Email verification error:", error);
    res.status(500).json({ error: "Verification failed" });
  }
};

// ── handleForgotPassword ──────────────────────────────────────────────────────

export const handleForgotPassword: RequestHandler = async (req, res) => {
  try {
    const email = (req.body?.email ?? "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ error: "Email is required" });
    }

    const result = await query(
      "SELECT id, email_verified FROM users WHERE email = $1",
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "No account found with this email" });
    }

    if (!result.rows[0].email_verified) {
      return res.status(400).json({ error: "Please verify your email first before resetting password" });
    }

    const userId = result.rows[0].id;
    const resetToken = crypto.randomBytes(32).toString("hex");

    await query(
      `INSERT INTO password_resets (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
      [userId, resetToken]
    );

    try {
      await sendPasswordResetEmail(email, resetToken);
      console.log(`Password reset email sent to ${email}`);
      res.json({ success: true, message: "Password reset link sent to your email" });
    } catch (emailErr: any) {
      console.error("Password reset email send failed:", emailErr);
      res.status(500).json({ error: "Failed to send reset email. Please try again later." });
    }
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

// ── handleResetPassword ───────────────────────────────────────────────────────

export const handleResetPassword: RequestHandler = async (req, res) => {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body);

    const result = await query(
      `SELECT id, user_id FROM password_resets
       WHERE token = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: "Invalid or expired reset link" });
    }

    const { id: resetId, user_id } = result.rows[0];
    const hashed = await hashPassword(password);
    await query("UPDATE users SET password = $1 WHERE id = $2", [hashed, user_id]);
    await query("UPDATE password_resets SET used_at = NOW() WHERE id = $1", [resetId]);

    res.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error("Reset password error:", error);
    res.status(500).json({ error: "Password reset failed" });
  }
};
