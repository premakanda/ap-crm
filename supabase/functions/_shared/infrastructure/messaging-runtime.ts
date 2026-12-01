import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Messaging } from "../application/messaging.ts";
import { BackendError } from "../domain/errors.ts";
import { SupabaseMessagingStore } from "./supabase-messaging.ts";
import { SupabaseRepositories } from "./supabase-repositories.ts";
import { TelegramAdapter } from "./telegram-adapter.ts";
import { securityRuntime } from "./security-runtime.ts";

export function messagingRuntime(endpoint: "send-message" | "telegram-webhook") {
  const security = securityRuntime(endpoint);
  const required = (name: string) => {
    const value = Deno.env.get(name);
    if (!value) throw new Error("Messaging environment is incomplete");
    return value;
  };
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const url = required("SUPABASE_URL");
  const client = createClient(url, required("SUPABASE_SERVICE_ROLE_KEY"), options);
  const auth = createClient(url, required("SUPABASE_ANON_KEY"), options);
  const staff = new SupabaseRepositories(client);
  const messaging = new Messaging(
    new SupabaseMessagingStore(client),
    new TelegramAdapter(required("TELEGRAM_BOT_TOKEN")),
    required("TELEGRAM_INTEGRATION_KEY"),
  );
  return {
    security,
    messaging,
    secret: required("TELEGRAM_WEBHOOK_SECRET"),
    authenticate: async (token: string) => {
      const { data, error } = await auth.auth.getUser(token);
      if (error || !data.user) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await staff.findById(data.user.id);
      if (!actor) throw new BackendError("FORBIDDEN", "Staff access is required");
      return security.actor(actor);
    },
    log: security.log,
  };
}
