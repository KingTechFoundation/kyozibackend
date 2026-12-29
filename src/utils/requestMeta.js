export function getRequestMeta(req) {
  const ipAddress = (req.ip || req.socket?.remoteAddress || "unknown").slice(
    0,
    64
  );
  const userAgentRaw = req.get("user-agent");
  const userAgent =
    typeof userAgentRaw === "string" ? userAgentRaw.slice(0, 500) : null;

  return { ipAddress, userAgent };
}
