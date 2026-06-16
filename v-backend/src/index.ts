import "dotenv/config";

import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { initializeDatabase } from "./db.js";
import { authMiddleware } from "./auth.js";
import {
  handleSignup,
  handleLogin,
  handleRefreshToken,
  handleLogout,
  handleVerifyEmail,
  handleForgotPassword,
  handleResetPassword,
  handleResendVerification,
} from "./routes/auth.js";
import {
  handleUpload,
  handleListFiles,
  handleDownloadFile,
  handleDeleteFile,
  handlePermanentDeleteFile,
  handleRenameFile,
  handleTagFile,
  handleGetFileDetails,
  handleRestoreFile,
  handleCreateFolder,
  handleListFolders,
  handleDeleteFolder,
  handleRenameFolder,
  handleMoveFile,
  handleGetStorageStats,
} from "./routes/files.js";
import {
  handleCreateShareLink,
  handleGetShareLinks,
  handleRevokeShareLink,
  handlePublicDownload,
} from "./routes/shares.js";
import {
  handleListConnections,
  handleRequestConnection,
  handleAcceptConnection,
  handleDeleteConnection,
} from "./routes/connections.js";
import {
  handleShareMemories,
  handleRevokeMemory,
  handleGetSharedWithMe,
  handleGetSuggestions,
  handleScanAll,
} from "./routes/memories.js";
import {
  adminMiddleware,
  handleAdminStats,
  handleAdminListUsers,
  handleAdminToggleVerify,
  handleAdminToggleAdmin,
  handleAdminDeleteUser,
  handleAdminListFiles,
  handleAdminDeleteFile,
  handleAdminDownloadFile,
} from "./routes/admin.js";
import {
  handleUploadProfilePhoto,
  handleGetProfilePhoto,
} from "./routes/users.js";
import { decryptionLimiter } from "./lib/rateLimit.js";

const PORT = parseInt(process.env.PORT ?? "3000", 10);

const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

const profilePhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

// Rate limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: "Too many attempts, please try again later" },
  standardHeaders: true,
  legacyHeaders: false,
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 50,
  message: { error: "Upload limit reached, try again later" },
  standardHeaders: true,
  legacyHeaders: false,
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: { error: "Too many requests" },
  standardHeaders: true,
  legacyHeaders: false,
});

const publicDownloadLimiter = decryptionLimiter; // Consolidate to strict forensic limiter

import { initFaceDetection } from "./lib/faceRecognition.js";

async function startServer() {
  await initializeDatabase();
  await initFaceDetection();

  const app = express();

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  // CORS
  const allowedOrigins = process.env.CORS_ORIGIN || "*";
  if (process.env.NODE_ENV === "production" && allowedOrigins === "*") {
    throw new Error(
      "CORS_ORIGIN must be set to a specific origin in production (e.g. your frontend URL)."
    );
  }
  app.use(
    cors({
      origin: allowedOrigins === "*" ? true : allowedOrigins.split(",").map((o) => o.trim()),
      credentials: true,
    })
  );

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(cookieParser());

  // Global rate limit
  app.use("/api/", apiLimiter);

  // Auth routes
  app.post("/api/auth/signup", authLimiter, handleSignup);
  app.post("/api/auth/login", authLimiter, handleLogin);
  app.post("/api/auth/refresh", handleRefreshToken);
  app.post("/api/auth/logout", handleLogout);
  app.get("/api/auth/verify-email", handleVerifyEmail);
  app.post("/api/auth/forgot-password", authLimiter, handleForgotPassword);
  app.post("/api/auth/reset-password", authLimiter, handleResetPassword);
  app.post("/api/auth/resend-verification", authLimiter, handleResendVerification);

  // Admin routes (admin only)
  app.get("/api/admin/stats", adminMiddleware, handleAdminStats);
  app.get("/api/admin/users", adminMiddleware, handleAdminListUsers);
  app.put("/api/admin/users/:id/verify", adminMiddleware, handleAdminToggleVerify);
  app.put("/api/admin/users/:id/admin", adminMiddleware, handleAdminToggleAdmin);
  app.delete("/api/admin/users/:id", adminMiddleware, handleAdminDeleteUser);
  app.get("/api/admin/files", adminMiddleware, handleAdminListFiles);
  app.get("/api/admin/files/:id/download", adminMiddleware, decryptionLimiter, handleAdminDownloadFile);
  app.delete("/api/admin/files/:id", adminMiddleware, handleAdminDeleteFile);

  // File routes (protected)
  app.post("/api/files/upload", authMiddleware, uploadLimiter, fileUpload.array("files", 20), handleUpload);
  
  // Profile Photo routes
  app.post("/api/users/profile-photo", authMiddleware, uploadLimiter, profilePhotoUpload.single("photo"), handleUploadProfilePhoto);
  app.get("/api/users/:id/profile-photo", authMiddleware, handleGetProfilePhoto);

  app.get("/api/files", authMiddleware, handleListFiles);
  app.get("/api/files/stats", authMiddleware, handleGetStorageStats); // Must be before /:id
  app.get("/api/files/:id", authMiddleware, handleGetFileDetails);
  app.get("/api/files/:id/download", authMiddleware, decryptionLimiter, handleDownloadFile);
  app.delete("/api/files/:id", authMiddleware, handleDeleteFile);
  app.delete("/api/files/:id/permanent", authMiddleware, handlePermanentDeleteFile);
  app.put("/api/files/:id/rename", authMiddleware, handleRenameFile);
  app.put("/api/files/:id/tag", authMiddleware, handleTagFile);
  app.post("/api/files/:id/restore", authMiddleware, handleRestoreFile);
  app.put("/api/files/:id/move", authMiddleware, handleMoveFile);

  // Folder routes (protected)
  app.post("/api/folders", authMiddleware, handleCreateFolder);
  app.get("/api/folders", authMiddleware, handleListFolders);
  app.delete("/api/folders/:id", authMiddleware, handleDeleteFolder);
  app.put("/api/folders/:id/rename", authMiddleware, handleRenameFolder);

  // Share link routes (protected)
  app.post("/api/files/:id/share", authMiddleware, handleCreateShareLink);
  app.get("/api/files/:id/shares", authMiddleware, handleGetShareLinks);
  app.delete("/api/shares/:token", authMiddleware, handleRevokeShareLink);

  // Connection routes (protected)
  app.get("/api/connections", authMiddleware, handleListConnections);
  app.post("/api/connections/request", authMiddleware, handleRequestConnection);
  app.post("/api/connections/accept", authMiddleware, handleAcceptConnection);
  app.delete("/api/connections/:id", authMiddleware, handleDeleteConnection);

  // Memories & Sharing logic (protected)
  app.post("/api/memories/share", authMiddleware, handleShareMemories);
  app.delete("/api/memories/revoke", authMiddleware, handleRevokeMemory);
  app.get("/api/memories/shared-with-me", authMiddleware, handleGetSharedWithMe);
  app.get("/api/memories/suggestions", authMiddleware, handleGetSuggestions);
  app.post("/api/memories/scan-all", authMiddleware, handleScanAll);

  // Public share download (no auth, rate-limited)
  app.get("/api/public/:token", publicDownloadLimiter, handlePublicDownload);

  // Generic error handler
  const genericErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(genericErrorHandler);

  const server = app.listen(PORT, () => {
    console.log(`VaultBox API running on http://localhost:${PORT}`);
  });

  server.on("error", (err: any) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n❌ Error: Port ${PORT} is already in use.`);
      console.error(`It looks like another terminal window is already running 'npm run dev'.`);
      console.error(`Please close the other terminal or kill the process using port ${PORT}.\n`);
    } else {
      console.error("Server error:", err);
    }
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
