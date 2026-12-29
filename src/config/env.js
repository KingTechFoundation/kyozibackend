import "dotenv/config";
import { z } from "zod";

const booleanString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGINS: z
    .string()
    .min(1)
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean)
    ),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  SUPABASE_URL: z.string().url("SUPABASE_URL must be a valid URL"),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .min(20, "SUPABASE_SERVICE_ROLE_KEY is required"),

  PIN_PEPPER: z
    .string()
    .min(
      32,
      "PIN_PEPPER must be at least 32 characters (generate a random 64-char hex string)"
    ),

  SESSION_COOKIE_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .default("kyozzi_session"),
  SESSION_TTL_HOURS: z.coerce.number().min(1).max(168).default(12),
  COOKIE_SECURE: booleanString,
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  COOKIE_DOMAIN: z.string().optional().default(""),

  LOGIN_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).default(15),
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS: z.coerce.number().int().min(3).default(15),
  LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).default(5),
  LOCKOUT_BASE_MINUTES: z.coerce.number().int().min(1).default(15),
  LOCKOUT_MAX_MINUTES: z.coerce.number().int().min(5).default(240),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  console.error(
    `[config] Invalid environment configuration:\n${details}\nCheck your backend/.env file against backend/.env.example.`
  );
  process.exit(1);
}

if (
  parsed.data.COOKIE_SAME_SITE === "none" &&
  !parsed.data.COOKIE_SECURE &&
  parsed.data.NODE_ENV === "production"
) {
  console.error(
    "[config] COOKIE_SAME_SITE=none requires COOKIE_SECURE=true in production."
  );
  process.exit(1);
}

export const env = Object.freeze(parsed.data);
