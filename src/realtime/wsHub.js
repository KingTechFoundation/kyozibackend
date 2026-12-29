import { WebSocketServer, WebSocket } from "ws";
import { env } from "../config/env.js";
import { ROLES } from "../config/roles.js";
import { getActiveSessionByToken } from "../services/authService.js";

/**
 * In-memory registry of authenticated WebSocket clients.
 * Each entry stores { ws, employeeId, role, branchId, authorisedBranchIds }.
 */
const connectedClients = new Set();

function parseCookieHeader(cookieHeader) {
  const map = {};
  if (typeof cookieHeader !== "string" || !cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

/**
 * Attaches an authenticated WebSocket server at `/ws` onto the Node HTTP server.
 * Validates the `HttpOnly` session cookie against Supabase before keeping the socket open.
 */
export function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  const allowedOrigins = new Set(env.CORS_ORIGINS);

  httpServer.on("upgrade", async (req, socket, head) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }

      const origin = req.headers.origin;
      if (origin && !allowedOrigins.has(origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }

      const cookies = parseCookieHeader(req.headers.cookie);
      const rawToken = cookies[env.SESSION_COOKIE_NAME];
      if (!rawToken || rawToken.length < 20) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      const session = await getActiveSessionByToken(rawToken);
      if (!session) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, session);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (ws, session) => {
    const client = {
      ws,
      employeeId: session.employee.id,
      role: session.employee.role,
      branchId: session.branch.id,
      authorisedBranchIds: session.employee.authorisedBranchIds,
      isAlive: true,
    };

    connectedClients.add(client);

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("close", () => {
      connectedClients.delete(client);
    });

    ws.on("error", () => {
      connectedClients.delete(client);
    });

    // Send immediate handshake confirmation
    ws.send(
      JSON.stringify({
        type: "ws:connected",
        role: client.role,
        branchId: client.branchId,
      })
    );
  });

  // Heartbeat keeps connections healthy behind proxies & cleans dead sockets
  const heartbeat = setInterval(() => {
    for (const client of connectedClients) {
      if (!client.isAlive) {
        connectedClients.delete(client);
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
  }, 30_000);
  heartbeat.unref?.();

  return wss;
}

/**
 * Broadcasts a real-time loan event to authorised connected devices.
 * - Boss receives events from ALL branches.
 * - Cashiers receive events for applications they submitted.
 * - Supervisors & Field Officers receive events for their authorised branches.
 */
export function broadcastLoanEvent(eventType, applicationSummary) {
  if (connectedClients.size === 0 || !applicationSummary) return;

  const payload = JSON.stringify({
    type: eventType,
    application: applicationSummary,
    timestamp: new Date().toISOString(),
  });

  for (const client of connectedClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    const isBoss = client.role === ROLES.BOSS;
    const isSubmitter =
      client.role === ROLES.CASHIER &&
      client.employeeId === applicationSummary.submittedById;
    const isBranchStaff =
      client.role !== ROLES.CASHIER &&
      client.authorisedBranchIds.includes(applicationSummary.branchId);

    if (isBoss || isSubmitter || isBranchStaff) {
      client.ws.send(payload);
    }
  }
}
