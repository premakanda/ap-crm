import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Crm } from "../_shared/application/crm.ts";
import { SupabaseRepositories } from "../_shared/infrastructure/supabase-repositories.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { changeLeadStatusHandler } from "../_shared/adapters/change-lead-status-http.ts";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
import { corsOrigins, securityRuntime } from "../_shared/infrastructure/security-runtime.ts";
const url = Deno.env.get("SUPABASE_URL")!;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, options);
const repositories = new SupabaseRepositories(
  createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, options),
);
const crm = new Crm(repositories, { now: () => new Date().toISOString() }, {
  next: () => crypto.randomUUID(),
});
const security = securityRuntime("change-lead-status");
Deno.serve(browserCors(
  security.protect(changeLeadStatusHandler({
    authenticate: async (token) => {
      const { data, error } = await auth.auth.getUser(token);
      if (error || !data.user) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await repositories.findById(data.user.id);
      if (!actor) throw new BackendError("FORBIDDEN", "Staff access is required");
      return security.actor(actor);
    },
    change: (actor, id, status, dates) => crm.changeLeadStatus(actor, id, status, dates),
    priority: (actor, id, priority) => crm.changeLeadPriority(actor, id, priority),
    remove: (actor, id) => crm.deleteLead(actor, id),
    log: security.log,
  })),
  corsOrigins(),
));
