import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Crm } from "../_shared/application/crm.ts";
import { SupabaseRepositories } from "../_shared/infrastructure/supabase-repositories.ts";
import { SupabaseWebsiteStore } from "../_shared/infrastructure/supabase-website.ts";
import { websiteLeadHandler } from "../_shared/adapters/website-http.ts";
import { requestLimit } from "../_shared/adapters/production-security.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { MockAIProvider } from "../_shared/infrastructure/mock-ai-provider.ts";
import type { AIProvider } from "../_shared/application/ai-assistant.ts";

const url = Deno.env.get("TEST_SUPABASE_URL");
if (url !== "http://127.0.0.1:54321") {
  throw new Error("Only local synthetic website tests are permitted");
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const server = createClient(url, Deno.env.get("TEST_SUPABASE_SERVICE_KEY")!, options);
const anonymous = createClient(url, Deno.env.get("TEST_SUPABASE_ANON_KEY")!, options);
const employee = createClient(url, Deno.env.get("TEST_SUPABASE_ANON_KEY")!, options);
function checked<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error || result.data == null) {
    throw new Error("Website test database operation failed; details withheld");
  }
  return result.data as NonNullable<T>;
}

Deno.test("website required comment integration: UNKNOWN survives AI outage and retry after recovery", async () => {
  const integration = "synthetic-comment-" + crypto.randomUUID();
  const ids = Array.from({ length: 10 }, () => crypto.randomUUID());
  const available = [...ids];
  const keys = Array.from({ length: 3 }, () => crypto.randomUUID());
  let owned = false;
  const errors: string[] = [];
  try {
    for (const table of ["customers", "leads"]) {
      assert.equal(checked(await server.from(table).select("id").in("id", ids)).length, 0);
    }
    assert.equal(
      checked(
        await server.from("webhook_events").select("id").eq("channel", "WEBSITE").eq(
          "integration_key",
          integration,
        ),
      ).length,
      0,
    );
    owned = true;
    let fail = true;
    const mock = new MockAIProvider();
    const provider: AIProvider = {
      generate: (prompt) =>
        fail ? Promise.reject(new Error("Synthetic outage")) : mock.generate(prompt),
    };
    const crm = new Crm(
      new SupabaseRepositories(server),
      { now: () => new Date().toISOString() },
      { next: () => available.shift()! },
      new SupabaseWebsiteStore(server, integration),
      provider,
    );
    const origin = "https://synthetic.example.invalid";
    const handler = websiteLeadHandler({
      enabled: true,
      origins: [origin],
      limit: () => Promise.resolve(),
      submit: (key, body) => crm.submitWebsiteLead(key, { ...body }),
      log: () => {},
    });
    const contact = { name: "Синтетический Клиент", phone: "+999000000003" };
    const invoke = (key: string, comment?: string) =>
      handler(
        new Request(url + "/functions/v1/api/v1/leads", {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key },
          body: JSON.stringify({ ...contact, ...(comment === undefined ? {} : { comment }) }),
        }),
      );
    assert.equal((await invoke(keys[0])).status, 400);
    assert.equal((await invoke(keys[0], "")).status, 400);
    const comment = "Синтетическое отопление";
    assert.equal((await invoke(keys[1], comment)).status, 202);
    fail = false;
    // Reclassification changes UNKNOWN -> HEATING but must not cause identity conflict.
    assert.equal((await invoke(keys[1], comment)).status, 202);
    assert.equal((await invoke(keys[2], comment)).status, 202);
    const rows = checked(
      await server.from("leads").select("id,description,service_category").in("id", ids),
    );
    assert.equal(rows.length, 2);
    assert.equal(rows.filter((row) => row.service_category === "UNKNOWN").length, 1);
    assert.equal(rows.filter((row) => row.service_category === "HEATING").length, 1);
    assert.ok(rows.every((row) => row.description.length > 0));
    assert.equal(checked(await server.from("customers").select("id").in("id", ids)).length, 2);
  } finally {
    if (owned) {
      for (const table of ["leads", "customers"]) {
        try {
          if ((await server.from(table).delete().in("id", ids)).error) {
            errors.push("Own " + table + " cleanup failed");
          }
        } catch {
          errors.push("Own " + table + " cleanup failed");
        }
      }
      try {
        if (
          (await server.from("webhook_events").delete().eq("channel", "WEBSITE").eq(
            "integration_key",
            integration,
          ).in("external_event_id", keys)).error
        ) errors.push("Own event cleanup failed");
      } catch {
        errors.push("Own event cleanup failed");
      }
    }
    assert.deepEqual(errors, []);
  }
});
Deno.test("website API integration: atomic creation/replay/concurrency/no merge/rollback, rate limit and RPC grants", async () => {
  const integration = "synthetic-web-" + crypto.randomUUID();
  const ids = Array.from({ length: 100 }, () => crypto.randomUUID());
  const available = [...ids];
  const keys = Array.from({ length: 3 }, () => crypto.randomUUID());
  const origin = "https://synthetic.example.invalid";
  const body = {
    name: "Синтетический Клиент",
    phone: "+999000000001",
    comment: "Синтетическая заявка: отопление",
  };
  const quotaKeys = new Set<string>();
  const cleanupErrors: string[] = [];
  let fixturesOwned = false, loggedIn = false;
  try {
    for (const table of ["customers", "leads"]) {
      assert.equal(checked(await server.from(table).select("id").in("id", ids)).length, 0);
    }
    assert.equal(
      checked(
        await server.from("webhook_events").select("id").eq("channel", "WEBSITE").eq(
          "integration_key",
          integration,
        ),
      ).length,
      0,
    );
    fixturesOwned = true;
    const crm = new Crm(
      new SupabaseRepositories(server),
      { now: () => new Date().toISOString() },
      {
        next: () => {
          const id = available.shift();
          if (!id) throw new Error("Fixture IDs exhausted");
          return id;
        },
      },
      new SupabaseWebsiteStore(server, integration),
      new MockAIProvider(),
    );
    const handler = websiteLeadHandler({
      enabled: true,
      origins: [origin],
      limit: () =>
        requestLimit(
          async (key, limit) => {
            quotaKeys.add(key);
            const result = await server.rpc("consume_request_limit", {
              p_key_hash: key,
              p_limit: limit,
            });
            if (result.error) throw new BackendError("UNAVAILABLE", "Request guard unavailable");
            return checked(result);
          },
          `website-public:${integration}`,
          30,
        ),
      submit: (key, input) => crm.submitWebsiteLead(key, { ...input }),
      log: () => {},
    });
    const invoke = (key = keys[0], input = body) =>
      handler(
        new Request(url + "/functions/v1/api/v1/leads", {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key },
          body: JSON.stringify(input),
        }),
      );
    const remaining = 60000 - Date.now() % 60000;
    if (remaining < 8000) await new Promise((resolve) => setTimeout(resolve, remaining + 50));
    assert.equal((await invoke()).status, 202);
    const replay = await invoke();
    assert.equal(replay.status, 202);
    assert.deepEqual((await replay.json()).data, { accepted: true });
    const parallel = await Promise.all(Array.from({ length: 3 }, () => invoke()));
    assert.ok(parallel.every((result) => result.status === 202));
    assert.equal(checked(await server.from("customers").select("id").in("id", ids)).length, 1);
    assert.equal(
      (await invoke(keys[0], { ...body, comment: "Другая синтетическая заявка" })).status,
      409,
    );
    assert.equal((await invoke(keys[1])).status, 202);
    const customers = checked(await server.from("customers").select("id,name").in("id", ids));
    const leads = checked(
      await server.from("leads").select("id,customer_id,source,status,service_category").in(
        "id",
        ids,
      ),
    );
    assert.equal(customers.length, 2);
    assert.equal(leads.length, 2);
    assert.notEqual(leads[0].customer_id, leads[1].customer_id);
    assert.ok(
      leads.every((lead) =>
        lead.source === "WEBSITE" && lead.status === "NEW" && lead.service_category === "HEATING"
      ),
    );
    const input = {
      p_integration_key: integration,
      p_request_id: keys[2],
      p_customer_id: ids[29],
      p_lead_id: leads[0].id,
      p_name: body.name,
      p_phone: body.phone,
      p_comment: body.comment,
      p_service: "HEATING",
    };
    // Deliberate lead PK conflict after the customer INSERT must roll everything back.
    assert.equal((await server.rpc("submit_website_lead", input)).error?.code, "23505");
    assert.equal(checked(await server.from("customers").select("id").eq("id", ids[29])).length, 0);
    assert.equal(
      checked(
        await server.from("webhook_events").select("id").eq("integration_key", integration).eq(
          "external_event_id",
          keys[2],
        ),
      ).length,
      0,
    );
    assert.ok((await server.rpc("submit_website_lead", { ...input, p_phone: "invalid" })).error);
    assert.ok((await anonymous.rpc("submit_website_lead", input)).error);
    const email = Deno.env.get("TEST_STAFF_EMAIL")!,
      password = Deno.env.get("TEST_STAFF_PASSWORD")!;
    assert.ok(email.endsWith(".invalid"));
    const login = await employee.auth.signInWithPassword({ email, password });
    loggedIn = !!login.data.session;
    if (login.error || !login.data.session) throw new Error("Synthetic employee login unavailable");
    assert.ok((await employee.rpc("submit_website_lead", input)).error);
    assert.equal(
      checked(await employee.from("leads").select("id").in("id", ids).eq("source", "WEBSITE"))
        .length,
      2,
    );
    // Exercise the actual shared 30/min public quota, using replays rather than creating more rows.
    let limited: Response | undefined;
    for (let i = 0; i < 31; i++) {
      const response = await invoke();
      if (response.status === 429) {
        limited = response;
        break;
      }
      assert.equal(response.status, 202);
    }
    assert.ok(limited);
    assert.equal(limited.headers.get("Retry-After"), "60");
    assert.equal(checked(await server.from("leads").select("id").in("id", ids)).length, 2);
  } finally {
    if (fixturesOwned) {
      for (const table of ["leads", "customers"]) {
        try {
          if ((await server.from(table).delete().in("id", ids)).error) {
            cleanupErrors.push("Own " + table + " cleanup failed");
          }
        } catch {
          cleanupErrors.push("Own " + table + " cleanup failed");
        }
      }
      try {
        if (
          (await server.from("webhook_events").delete().eq("channel", "WEBSITE").eq(
            "integration_key",
            integration,
          ).in("external_event_id", keys)).error
        ) cleanupErrors.push("Own event cleanup failed");
      } catch {
        cleanupErrors.push("Own event cleanup failed");
      }
      if (quotaKeys.size) {
        try {
          if (
            (await server.from("request_rate_limits").delete().in("key_hash", [...quotaKeys])).error
          ) cleanupErrors.push("Own quota cleanup failed");
        } catch {
          cleanupErrors.push("Own quota cleanup failed");
        }
      }
    }
    if (loggedIn) {
      try {
        if ((await employee.auth.signOut({ scope: "local" })).error) {
          cleanupErrors.push("Own session logout failed");
        }
      } catch {
        cleanupErrors.push("Own session logout failed");
      }
    }
    assert.deepEqual(cleanupErrors, []);
  }
});
