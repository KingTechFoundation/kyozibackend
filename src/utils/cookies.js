import { env } from "../config/env.js";

function buildBaseCookieOptions() {
  const options = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: "/",
  };

  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }

  return options;
}

export function setSessionCookie(res, rawToken, expiresAtIso) {
  const maxAgeMs = Math.max(0, new Date(expiresAtIso).getTime() - Date.now());
  res.cookie(env.SESSION_COOKIE_NAME, rawToken, {
    ...buildBaseCookieOptions(),
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(env.SESSION_COOKIE_NAME, buildBaseCookieOptions());
}

export function readSessionToken(req) {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME];
  return typeof token === "string" && token.length >= 20 ? token : null;
}
