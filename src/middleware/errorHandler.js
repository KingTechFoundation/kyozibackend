import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

export function notFoundHandler(_req, _res, next) {
  return next(new AppError(404, "NOT_FOUND", "The requested endpoint was not found."));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    const payload = {
      code: err.code,
      message: err.message,
    };

    if (err.retryAfterSeconds !== null) {
      payload.retryAfterSeconds = err.retryAfterSeconds;
    }

    if (err.details !== null && err.statusCode === 400) {
      payload.details = err.details;
    }

    return res.status(err.statusCode).json(payload);
  }

  // Handle malformed JSON bodies cleanly without leaking internals.
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({
      code: "INVALID_JSON",
      message: "Request body contains invalid JSON.",
    });
  }

  // CORS origin rejection
  if (err?.message === "CORS_ORIGIN_DENIED") {
    return res.status(403).json({
      code: "CORS_DENIED",
      message: "Origin is not allowed.",
    });
  }

  // Never log request bodies or PINs! Log only safe error summary.
  console.error("[error]", {
    name: err?.name,
    message: err?.message,
    ...(env.NODE_ENV !== "production" ? { stack: err?.stack } : {}),
  });

  return res.status(500).json({
    code: "SERVER_ERROR",
    message: "An unexpected server error occurred. Please try again later.",
  });
}
