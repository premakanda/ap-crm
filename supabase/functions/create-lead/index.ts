import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Crm } from "../_shared/application/crm.ts";
import { createLeadHandler } from "../_shared/adapters/create-lead-http.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { SupabaseRepositories } from "../_shared/infrastructure/supabase-repositories.ts";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
import { corsOrigins, securityRuntime } from "../_shared/infrastructure/security-runtime.ts";
import { notificationRuntime } from "../_shared/infrastructure/lead-notifications.ts";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
if (!url || !serviceKey || !anonKey) throw new Error("Backend environment is incomplete");

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, anonKey, options);
const server = createClient(url, serviceKey, options);
const repositories = new SupabaseRepositories(server);
const crm = new Crm(
  repositories,
  { now: () => new Date().toISOString() },
  {
    next: () => crypto.randomUUID(),
  },
  undefined,
  undefined,
  notificationRuntime(server),
);

const security = securityRuntime("create-lead");
Deno.serve(browserCors(
  security.protect(createLeadHandler({
    authenticate: async (token) => {
      const { data, error } = await auth.auth.getUser(token);
      if (error || !data.user) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await repositories.findById(data.user.id);
      if (!actor) throw new BackendError("FORBIDDEN", "Staff access is required");
      return security.actor(actor);
    },
    createLead: (actor, input) => crm.createLead(actor, input),
    log: security.log,
  })),
  corsOrigins(),
));
