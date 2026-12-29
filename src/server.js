import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { attachWebSocketServer } from "./realtime/wsHub.js";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(
    `[server] Kyozzi Loan Portal API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
  );
});

attachWebSocketServer(server);

function shutdown(signal) {
  console.log(`[server] Received ${signal}. Closing server gracefully…`);
  server.close(() => {
    console.log("[server] Shutdown complete.");
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
