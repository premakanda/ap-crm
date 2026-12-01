import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { BackendError } from "../domain/errors.ts";
import {
  authenticatedQuotas,
  protectEndpoint,
  safeErrorLog,
} from "../adapters/production-security.ts";

export function corsOrigins(get = (name: string) => Deno.env.get(name)): string[] | undefined {
  const environment = get("APP_ENV") || "development";
  if (environment === "development") return undefined;
  if (environment !== "production") throw new Error("Invalid server environment");
  const origins = (get("CORS_ALLOWED_ORIGINS") || "").split(",").map((origin) => origin.trim());
  if (
    !origins.length || origins.some((origin) => {
      try {
        const url = new URL(origin);
        return url.origin !== origin || url.protocol !== "https:" || url.port !== "" ||
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.hostname.includes("*");
      } catch {
        return true;
      }
    })
  ) throw new Error("Production CORS configuration is incomplete");
  return origins;
}
export function securityRuntime(endpoint: string) {
  // Validate production settings at startup, including webhook-only workers.
  corsOrigins();
  const client = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const consume = async (keyHash: string, limit: number) => {
    const { data, error } = await client.rpc("consume_request_limit", {
      p_key_hash: keyHash,
      p_limit: limit,
    }).abortSignal(AbortSignal.timeout(3000));
    if (error || typeof data !== "boolean") {
      throw new BackendError("UNAVAILABLE", "Request guard unavailable");
    }
    return data;
  };
  return {
    ...authenticatedQuotas(endpoint, consume),
    protect: (handler: (request: Request) => Promise<Response>) => protectEndpoint(handler),
    log: safeErrorLog,
  };
}
