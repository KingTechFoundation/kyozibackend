import { createClient } from "@supabase/supabase-js";
import { env } from "./env.js";

/**
 * Singleton Supabase client using the server-only service_role key.
 * auth persistence/autoRefresh are disabled since this server manages its own
 * HttpOnly cookie sessions in PostgreSQL.
 */
export const supabase = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        "x-application-name": "kyozzi-loan-portal-auth-api",
      },
    },
  }
);
