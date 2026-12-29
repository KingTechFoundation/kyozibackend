import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

const MAX_TRACKED_KEYS = 20000;

/**
 * Lightweight, bounded in-memory sliding-window rate limiter.
 * Zero external dependencies and O(1) per request.
 * Note: If running multiple Node replicas in production, back this with
 * Redis or an API gateway rate limiter.
 */
function createRateLimiter({ windowMs, maxAttempts, message, keyBuilder }) {
  const buckets = new Map();

  // Periodically prune expired entries so memory remains bounded.
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(key);
      }
    }
  }, Math.min(windowMs, 60_000));
  cleanupInterval.unref?.();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyBuilder(req);
    let entry = buckets.get(key);

    if (!entry || now >= entry.resetAt) {
      if (buckets.size >= MAX_TRACKED_KEYS) {
        // Evict oldest insertion to keep memory strictly bounded under load.
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) {
          buckets.delete(oldestKey);
        }
      }
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, maxAttempts - entry.count);
    res.setHeader("X-RateLimit-Limit", String(maxAttempts));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader(
      "X-RateLimit-Reset",
      String(Math.ceil(entry.resetAt / 1000))
    );

    if (entry.count > maxAttempts) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.resetAt - now) / 1000)
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return next(
        new AppError(429, "RATE_LIMITED", message, { retryAfterSeconds })
      );
    }

    return next();
  };
}

export const loginRateLimiter = createRateLimiter({
  windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
  maxAttempts: env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  message:
    "Too many sign-in attempts. Please wait a few minutes before trying again.",
  keyBuilder: (req) => `login:${req.ip || req.socket?.remoteAddress || "unknown"}`,
});

export const adminActionRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 60,
  message: "Too many administrative requests. Please slow down.",
  keyBuilder: (req) => `admin:${req.auth?.employee?.id || req.ip || "unknown"}`,
});
