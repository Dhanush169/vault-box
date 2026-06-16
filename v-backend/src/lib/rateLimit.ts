import { rateLimit } from "express-rate-limit";

/**
 * Decryption Rate Limiter
 * Specifically designed to prevent mass-download or brute-force abuse 
 * of the server's decryption engine.
 */
export const decryptionLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 10,                 // 10 requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Security Alert: Too many decryption requests. Please wait a minute.",
  },
  skipSuccessfulRequests: false, // Apply to all attempts for security
});
