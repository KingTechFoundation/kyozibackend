import { clearSessionCookie, readSessionToken } from "../utils/cookies.js";
import { AppError } from "../utils/errors.js";
import { getActiveSessionByToken } from "../services/authService.js";

/**
 * Verifies the HttpOnly session cookie against PostgreSQL and populates req.auth.
 * Rejects expired, revoked, inactive, or branch-unauthorised sessions immediately.
 */
export async function requireAuth(req, res, next) {
  try {
    const rawToken = readSessionToken(req);
    if (!rawToken) {
      return next(
        new AppError(401, "UNAUTHENTICATED", "Authentication required.")
      );
    }

    const session = await getActiveSessionByToken(rawToken);
    if (!session) {
      clearSessionCookie(res);
      return next(
        new AppError(
          401,
          "SESSION_INVALID",
          "Your session has expired or is no longer valid. Please sign in again."
        )
      );
    }

    req.auth = session;
    return next();
  } catch (error) {
    return next(error);
  }
}
