import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

/**
 * Admin Supabase client — BYPASSES Row Level Security.
 * Only use in server-side code (API routes, server functions, scripts).
 * NEVER import this in frontend/client code.
 *
 * The client is created lazily on first use instead of at module load. A missing
 * secret used to throw while the server bundle was still evaluating, which takes
 * the whole Worker down at boot (every route 500s / the deploy "fails to launch").
 * Now the app still boots and only the server functions that need admin access
 * fail, with a message that names the missing variable.
 */

type ServerEnv = Record<string, string | undefined>;

function readEnv(): ServerEnv {
  // Cloudflare Workers expose bindings/vars on process.env through nodejs_compat.
  // Some hosts only define the non-VITE_ names, so accept both spellings.
  return typeof process === "undefined" ? {} : (process.env as ServerEnv);
}

function adminConfig(): { url: string; key: string } {
  const env = readEnv();
  const url = env["SUPABASE_URL"] ?? env["VITE_SUPABASE_URL"] ?? "";
  const key = env["SUPABASE_SERVICE_ROLE_KEY"] ?? env["SUPABASE_SERVICE_KEY"] ?? "";

  const missing = [
    ...(url ? [] : ["SUPABASE_URL (or VITE_SUPABASE_URL)"]),
    ...(key ? [] : ["SUPABASE_SERVICE_ROLE_KEY"]),
  ];

  if (missing.length) {
    throw new Error(
      `Supabase server credentials are missing on this deployment: ${missing.join(", ")}. ` +
        "Add them as runtime environment variables/secrets for the hosted worker (they are in .env locally, but .env is not deployed).",
    );
  }

  return { url, key };
}

let cached: SupabaseClient<Database> | undefined;

function getAdmin(): SupabaseClient<Database> {
  if (!cached) {
    const { url, key } = adminConfig();
    cached = createClient<Database>(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cached;
}

/**
 * Same surface as a real client, resolved on each property access so callers keep
 * using `supabaseAdmin.from(...)` / `.rpc(...)` unchanged.
 */
export const supabaseAdmin: SupabaseClient<Database> = new Proxy({} as SupabaseClient<Database>, {
  get(_target, prop) {
    const client = getAdmin() as unknown as Record<PropertyKey, unknown>;
    const value = client[prop];
    return typeof value === "function" ? value.bind(client) : value;
  },
  has(_target, prop) {
    return prop in (getAdmin() as unknown as object);
  },
});
