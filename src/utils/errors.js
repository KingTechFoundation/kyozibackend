export class AppError extends Error {
  constructor(statusCode, code, message, extra = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = extra.retryAfterSeconds ?? null;
    this.details = extra.details ?? null;
  }
}
