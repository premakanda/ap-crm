import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
const url = Deno.env.get("TEST_SUPABASE_URL");
if (url !== "http://127.0.0.1:54321") throw new Error("Only local synthetic smoke is permitted");
const anonKey = Deno.env.get("TEST_SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("TEST_SUPABASE_SERVICE_KEY")!;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const browser = createClient(url, anonKey, options);
const anonymous = createClient(url, anonKey, options);
const server = createClient(url, serviceKey, options);
function checked<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error || result.data == null) {
    throw new Error("Local smoke operation failed; details withheld");
  }
  return result.data as NonNullable<T>;
}
Deno.test("production preparation: local Auth/dialogs/AI smoke and shared quota/RLS", async () => {
  const key = crypto.randomUUID().replaceAll("-", "").repeat(2);
  let sessionCreated = false;
  const cleanupErrors: string[] = [];
  try {
    const email = Deno.env.get("TEST_STAFF_EMAIL")!,
      password = Deno.env.get("TEST_STAFF_PASSWORD")!;
    assert.ok(email.endsWith(".invalid"), "Synthetic staff required");
    const login = await browser.auth.signInWithPassword({ email, password });
    sessionCreated = !!login.data.session;
    if (login.error || !login.data.user || !login.data.session) throw new Error("Synthetic login failed; details withheld");
    const data = login.data;
    assert.ok(data.session);
    const profile = checked(
      await browser.from("profiles").select("role").eq("id", data.user!.id).single(),
    );
    assert.ok(["ADMIN", "MANAGER"].includes(profile.role));
    const dialogs = checked(
      await browser.from("conversations").select("id").eq("integration_key", "synthetic-bot").limit(
        1,
      ),
    );
    assert.equal(dialogs.length, 1);
    const response = await fetch(url + "/functions/v1/ai-assistant", {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: "Bearer " + data.session!.access_token,
        "Content-Type": "application/json",
        Origin: "http://127.0.0.1:5173",
      },
      body: JSON.stringify({ conversationId: dialogs[0].id }),
    });
    const answer = await response.json();
    assert.equal(response.status, 200);
    assert.equal(typeof answer.data.summary, "string");
    assert.equal(typeof answer.data.suggestedReply, "string");
    assert.ok(Array.isArray(answer.data.sources));
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const denied = await fetch(url + "/functions/v1/ai-assistant", {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: dialogs[0].id }),
    });
    await denied.text();
    assert.equal(denied.status, 401);
    // Avoid a fixed-window boundary during the concurrent assertion.
    const remaining = 60000 - Date.now() % 60000;
    if (remaining < 5000) await new Promise((resolve) => setTimeout(resolve, remaining + 50));
    const input = { p_key_hash: key, p_limit: 3 };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => server.rpc("consume_request_limit", input)),
    );
    const flags = results.map(checked);
    assert.equal(flags.filter(Boolean).length, 3);
    assert.equal(flags.filter((value) => !value).length, 5);
    checked(
      await server.from("request_rate_limits").update({ window_start: "2020-01-01T00:00:00Z" }).eq(
        "key_hash",
        key,
      ).select(),
    );
    assert.equal(checked(await server.rpc("consume_request_limit", input)), true);
    assert.ok(
      (await server.rpc("consume_request_limit", { p_key_hash: "invalid", p_limit: 3 })).error,
    );
    for (const client of [anonymous, browser]) {
      assert.ok((await client.rpc("consume_request_limit", input)).error);
      assert.ok((await client.from("request_rate_limits").select("key_hash")).error);
      assert.ok(
        (await client.from("request_rate_limits").insert({
          key_hash: key,
          window_start: new Date().toISOString(),
          hits: 1,
        })).error,
      );
    }
  } finally {
    // Independent cleanup; never delete counters or sessions belonging to other runs.
    try {
      const removed = await server.from("request_rate_limits").delete().eq("key_hash", key).select(
        "key_hash",
      );
      if (removed.error) cleanupErrors.push("Own quota fixture cleanup failed");
    } catch {
      cleanupErrors.push("Own quota fixture cleanup failed");
    }
    if (sessionCreated) {
      try {
        if ((await browser.auth.signOut({ scope: "local" })).error) {
          cleanupErrors.push("Smoke session logout failed");
        }
      } catch {
        cleanupErrors.push("Smoke session logout failed");
      }
    }
    assert.deepEqual(cleanupErrors, []);
  }
});
