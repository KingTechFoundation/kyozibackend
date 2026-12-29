import crypto from "node:crypto";
import { promisify } from "node:util";
import { env } from "../config/env.js";

const scryptAsync = promisify(crypto.scrypt);

// Memory-hard OWASP-appropriate scrypt parameters (fast ~30-60ms, zero native addons)
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;
const SALT_BYTES = 16;

// Precomputed dummy hash used to equalize response timing when a PIN is not found
let cachedDummyHashPromise = null;

/**
 * Computes a deterministic, server-keyed HMAC-SHA256 blind index of a 5-digit PIN.
 * Enables O(1) indexed lookup in PostgreSQL without storing plaintext PINs or
 * exposing PINs to offline rainbow tables if the database is compromised.
 */
export function computePinLookupHash(pin) {
  return crypto
    .createHmac("sha256", env.PIN_PEPPER)
    .update(`kyozzi-pin-v1:${pin}`, "utf8")
    .digest("hex");
}

/**
 * Hashes a 5-digit PIN with a per-employee random salt using memory-hard scrypt.
 * Format: scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>
 */
export async function hashPin(pin) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = await scryptAsync(pin, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });

  return [
    "scrypt",
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString("hex"),
    derived.toString("hex"),
  ].join("$");
}

/**
 * Verifies a plaintext 5-digit PIN against a stored scrypt hash in constant time.
 */
export async function verifyPinHash(pin, storedHash) {
  if (typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const hashHex = parts[5];

  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    !saltHex ||
    !hashHex
  ) {
    return false;
  }

  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  if (salt.length === 0 || expected.length === 0) return false;

  const derived = await scryptAsync(pin, salt, expected.length, {
    N: n,
    r,
    p,
  });

  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Runs a dummy scrypt comparison when no employee matched the lookup index,
 * helping prevent timing-based probing of valid PINs.
 */
export async function runDummyPinVerification(pin) {
  if (!cachedDummyHashPromise) {
    cachedDummyHashPromise = hashPin("00000");
  }
  const dummyHash = await cachedDummyHashPromise;
  await verifyPinHash(pin, dummyHash);
}

/**
 * Generates an opaque, cryptographically strong session token for HttpOnly cookie.
 */
export function generateSessionToken() {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Hashes a session token with SHA-256 before database storage or lookup.
 */
export function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}
