/**
 * Google-Style "No Compromise" Forensic Encryption Module
 * 
 * Elite Hardening:
 * - DEK/KEK GCM Hierarchy (AES-256-GCM for both layers)
 * - Log Throttling (Anti-Flood)
 * - Sliding Window Anomaly Detection (Anti-Probing)
 * - Replay Detection (Anti-Reuse)
 * - Strict Memory Zeroing (fill(0))
 */

import crypto from "crypto";
import { Readable } from "stream";
import { query } from "../db.js";

const AES_KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEK_CACHE_TTL_MS = 5 * 60 * 1000;
const CURRENT_KEY_VERSION = 1;

// ── Forensic State ───────────────────────────────────────────────────────────

let _cachedKek: Buffer | null = null;
let _cacheExpiry: number = 0;

// Log Throttling & Anomaly Detection State
const _logHistory: number[] = [];
const _failureHistory: number[] = [];
const LOG_THROTTLE_WINDOW_MS = 10 * 1000; // 10s
const LOG_MAX_PER_WINDOW = 50;
const ANOMALY_WINDOW_MS = 60 * 1000;      // 1m
const ANOMALY_FAILURE_THRESHOLD = 10;

// Replay Detection (Recent decryption IDs)
const _recentDecryptions = new Set<string>();
const REPLAY_CACHE_SIZE = 1000;

// ── Forensic Core ────────────────────────────────────────────────────────────

/**
 * Sanitized & Throttled Audit Logger
 */
function auditLog(action: string, metadata: any) {
  const now = Date.now();
  
  // 1. Throttle check
  while (_logHistory.length > 0 && _logHistory[0] < now - LOG_THROTTLE_WINDOW_MS) {
    _logHistory.shift();
  }
  if (_logHistory.length >= LOG_MAX_PER_WINDOW) {
    if (_logHistory.length === LOG_MAX_PER_WINDOW) {
      console.warn("[SECURITY_NOTICE] Log throttling engaged. Ignoring further events for 10s.");
      _logHistory.push(now); // Sentinel
    }
    return;
  }
  _logHistory.push(now);

  // 2. Anomaly Detection (Failure patterns)
  if (action.includes("FAILURE")) {
    _failureHistory.push(now);
    while (_failureHistory[0] < now - ANOMALY_WINDOW_MS) {
      _failureHistory.shift();
    }
    if (_failureHistory.length >= ANOMALY_FAILURE_THRESHOLD) {
      console.error(`[SECURITY_ALERT] High frequency of decryption failures detected (${_failureHistory.length} in 1m). Possible probing attack.`);
    }
  }

  // 3. Sanitized log output
  const safeMetadata = { ...metadata };
  const secrets = ["dataIv", "dataTag", "encryptedDek", "dekIv", "dekTag", "kek", "dek", "key"];
  secrets.forEach(s => delete safeMetadata[s]);
  
  console.info(`[SECURITY_AUDIT] ${new Date().toISOString()} | ${action} | ${JSON.stringify(safeMetadata)}`);
}

function zero(buf: Buffer | null) {
  if (buf) buf.fill(0);
}

/**
 * Replay Protection: Prevents reuse of transaction/file IDs in a short window.
 */
function checkReplay(id: string): boolean {
  if (_recentDecryptions.has(id)) {
    auditLog("REPLAY_ATTEMPT", { id });
    return true;
  }
  _recentDecryptions.add(id);
  if (_recentDecryptions.size > REPLAY_CACHE_SIZE) {
    const first = _recentDecryptions.values().next().value;
    if (first !== undefined) _recentDecryptions.delete(first);
  }
  return false;
}

// ── Crypto Operations ─────────────────────────────────────────────────────────

async function getMasterKek(): Promise<Buffer> {
  const now = Date.now();
  if (_cachedKek && now < _cacheExpiry) return _cachedKek;

  if (_cachedKek) {
    zero(_cachedKek);
    _cachedKek = null;
  }

  const b64Priv = process.env.RSA_PRIVATE_KEY;
  if (!b64Priv) throw new Error("SEC_FATAL_KEY");

  let wrappedKekB64: string | null = null;
  const res = await query("SELECT wrapped_key FROM enc_config WHERE key_name = $1", ["master_kek"]).catch(() => ({ rows: [] }));
  if (res.rows.length > 0) wrappedKekB64 = res.rows[0].wrapped_key;

  if (!wrappedKekB64) {
    wrappedKekB64 = process.env.MASTER_ENCRYPTED_KEK || null;
    if (wrappedKekB64) {
      await query("INSERT INTO enc_config (key_name, wrapped_key) VALUES ($1, $2) ON CONFLICT (key_name) DO UPDATE SET wrapped_key = $2", ["master_kek", wrappedKekB64]).catch(console.error);
    }
  }

  if (!wrappedKekB64) throw new Error("SEC_FATAL_KEK");

  const privKey = Buffer.from(b64Priv, "base64").toString("utf8");
  const wrappedKek = Buffer.from(wrappedKekB64, "base64");

  try {
    const unwrapped = crypto.privateDecrypt(
      { key: privKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
      wrappedKek
    );
    _cachedKek = unwrapped;
    _cacheExpiry = now + KEK_CACHE_TTL_MS;
    auditLog("KEK_UNWRAP", { status: "success" });
    return _cachedKek;
  } catch (err: any) {
    console.error("[CRITICAL] RSA Decryption failed:", err.message);
    if (err.stack) console.error(err.stack);
    auditLog("KEK_UNWRAP_FAILURE", { error: "RSA_FAIL", detail: err.message });
    throw new Error("SEC_FAIL");
  }
}

export interface EncryptionMetadata {
  dataIv: string;
  dataTag: string;
  encryptedDek: string;
  dekIv: string;
  dekTag: string;
  keyVersion: number;
}

async function wrapDek(dek: Buffer): Promise<{ encryptedDek: string; dekIv: string; dekTag: string }> {
  const kek = await getMasterKek();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", kek, iv);
  
  const encrypted = Buffer.concat([cipher.update(dek), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    encryptedDek: encrypted.toString("base64"),
    dekIv: iv.toString("base64"),
    dekTag: tag.toString("base64"),
  };
}

async function unwrapDek(encryptedDekB64: string, dekIvB64: string, dekTagB64: string): Promise<Buffer> {
  const kek = await getMasterKek();
  const iv = Buffer.from(dekIvB64, "base64");
  const tag = Buffer.from(dekTagB64, "base64");
  const ciphertext = Buffer.from(encryptedDekB64, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", kek, iv);
  decipher.setAuthTag(tag);
  
  const dek = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return dek;
}

export async function encryptBuffer(plaintext: Buffer): Promise<{ ciphertext: Buffer; metadata: EncryptionMetadata }> {
  const dek = crypto.randomBytes(AES_KEY_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  
  const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const wraps = await wrapDek(dek);
  zero(dek);

  return {
    ciphertext,
    metadata: {
      dataIv: iv.toString("base64"),
      dataTag: tag.toString("base64"),
      encryptedDek: wraps.encryptedDek,
      dekIv: wraps.dekIv,
      dekTag: wraps.dekTag,
      keyVersion: CURRENT_KEY_VERSION,
    },
  };
}

export async function decryptBuffer(ciphertext: Buffer, metadata: EncryptionMetadata, auditCtx: any = {}): Promise<Buffer> {
  if (auditCtx.id && checkReplay(auditCtx.id)) throw new Error("SEC_REPLAY");
  
  let dek: Buffer | null = null;
  try {
    dek = await unwrapDek(metadata.encryptedDek, metadata.dekIv, metadata.dekTag);
    const decipher = crypto.createDecipheriv("aes-256-gcm", dek, Buffer.from(metadata.dataIv, "base64"));
    decipher.setAuthTag(Buffer.from(metadata.dataTag, "base64"));

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    auditLog("DECRYPTION_SUCCESS", auditCtx);
    return plaintext;
  } catch (err: any) {
    auditLog("DECRYPTION_FAILURE", { ...auditCtx, error: "INTEGRITY_FAIL" });
    throw new Error("SEC_FAIL");
  } finally {
    zero(dek);
  }
}

export async function createDecryptStream(metadata: EncryptionMetadata, auditCtx: any = {}) {
  if (auditCtx.id && checkReplay(auditCtx.id)) throw new Error("SEC_REPLAY");

  let dek: Buffer | null = null;
  try {
    dek = await unwrapDek(metadata.encryptedDek, metadata.dekIv, metadata.dekTag);
    const decipher = crypto.createDecipheriv("aes-256-gcm", dek, Buffer.from(metadata.dataIv, "base64"));
    decipher.setAuthTag(Buffer.from(metadata.dataTag, "base64"));
    
    decipher.on("end", () => zero(dek));
    decipher.on("error", () => zero(dek));

    auditLog("DECRYPTION_STREAM_START", auditCtx);
    return decipher;
  } catch (err: any) {
    zero(dek);
    auditLog("DECRYPTION_STREAM_FAILURE", { ...auditCtx, error: "INIT_FAIL" });
    throw new Error("SEC_FAIL");
  }
}

export async function rotateMasterKek(newWrappedKekB64: string) {
  auditLog("KEK_ROTATION_START", { detail: "Initiating Master KEK rotation" });
  await getMasterKek(); // Ensure current KEK is cached
  
  const b64Priv = process.env.RSA_PRIVATE_KEY;
  if (!b64Priv) throw new Error("SEC_FATAL_KEY");
  const privKey = Buffer.from(b64Priv, "base64").toString("utf8");
  const newKek = crypto.privateDecrypt(
    { key: privKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
    Buffer.from(newWrappedKekB64, "base64")
  );

  await query("UPDATE enc_config SET wrapped_key = $1 WHERE key_name = $2", [newWrappedKekB64, "master_kek"]);
  
  zero(_cachedKek);
  _cachedKek = newKek;
  _cacheExpiry = Date.now() + KEK_CACHE_TTL_MS;
  
  auditLog("KEK_ROTATION_COMPLETE", { status: "success" });
}

export { CURRENT_KEY_VERSION };
