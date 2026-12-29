import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import authRoutes from "./routes/authRoutes.js";
import branchRoutes from "./routes/branchRoutes.js";
import loanRoutes from "./routes/loanRoutes.js";
import {
  errorHandler,
  notFoundHandler,
} from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");

  if (env.TRUST_PROXY > 0) {
    app.set("trust proxy", env.TRUST_PROXY);
  }

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "same-site" },
    })
  );

  // Strict origin allowlist with credentials for HttpOnly session cookies
  const allowedOrigins = new Set(env.CORS_ORIGINS);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        return callback(new Error("CORS_ORIGIN_DENIED"));
      },
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Accept"],
    })
  );

  app.use(cookieParser());

  // Prevent caching of sensitive auth & loan responses
  app.use(["/api/auth", "/api/loans"], (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Health check
  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "kyozzi-loan-portal-api",
    });
  });

  // Public branches (tiny JSON)
  app.use("/api/branches", express.json({ limit: "16kb" }), branchRoutes);

  // Strict small body limit on authentication endpoints
  app.use("/api/auth", express.json({ limit: "16kb" }), authRoutes);

  // Larger JSON limit on loan endpoints to accommodate base64 pen signatures & thumbprints
  app.use("/api/loans", express.json({ limit: "10mb" }), loanRoutes);

  // 404 & centralized error handler
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
