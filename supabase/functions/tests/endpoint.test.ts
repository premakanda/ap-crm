import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { withFixtureCleanup } from "./fixture-cleanup.ts";

const url = Deno.env.get("TEST_SUPABASE_URL");
const key = Deno.env.get("TEST_SUPABASE_SERVICE_KEY");
const anon = Deno.env.get("TEST_SUPABASE_ANON_KEY");
Deno.test({
  name: "Local Edge Function: verified JWT, database roles, validation and safe responses",
  fn: async () => {
    if (!url || !key || !anon || !/^http:\/\/(?:127\.0\.0\.1|localhost):54321$/.test(url)) {
      throw new Error("Endpoint tests require the local stack");
    }
    const options = { auth: { persistSession: false, autoRefreshToken: false } };
    const admin = createClient(url, key, options);
    const users = ["ADMIN", "MANAGER", "NONE"].map((role) => ({ role, id: crypto.randomUUID() }));
    const marker = crypto.randomUUID();
    const customerId = crypto.randomUUID();
    const tokens: Record<string, string> = {};
    await withFixtureCleanup(async () => {
      const customer = await admin.from("customers").insert({
        id: customerId,
        name: "Synthetic endpoint " + marker,
      });
      assert.equal(customer.error, null);
      for (const { role, id } of users) {
        const email = role.toLowerCase() + "-" + marker + "@sprint03.invalid";
        const password = crypto.randomUUID() + crypto.randomUUID();
        const created = await admin.auth.admin.createUser({
          id,
          email,
          password,
          email_confirm: true,
          user_metadata: { role: "ADMIN" },
        });
        assert.equal(created.error, null);
        assert.equal(created.data.user!.id, id);
        if (role !== "NONE") {
          const profile = await admin.from("profiles").insert({
            id,
            role,
            display_name: "Synthetic " + role,
          });
          assert.equal(profile.error, null);
        }
        const client: ReturnType<typeof createClient> = createClient(url, anon, options);
        const signed = await client.auth.signInWithPassword({ email, password });
        assert.equal(signed.error, null);
        tokens[role] = signed.data.session!.access_token;
      }
      const invoke = (body: unknown, token?: string, method = "POST") =>
        fetch(url + "/functions/v1/create-lead", {
          method,
          headers: {
            apikey: anon,
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
        });
      const input = { customerId, description: "Synthetic endpoint request" };
      for (const role of ["ADMIN", "MANAGER"]) {
        const response = await invoke(input, tokens[role]);
        const body = await response.json();
        assert.equal(response.status, 201, JSON.stringify(body));
        assert.equal(body.data.status, "NEW");
        assert.equal(body.data.source, "CRM");
        assert.ok(!JSON.stringify(body).includes(key));
        const change = (input: unknown, token = tokens[role]): Promise<Response> =>
          fetch(url + "/functions/v1/change-lead-status", {
            method: "POST",
            headers: {
              apikey: anon,
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
              Origin: "http://127.0.0.1:5173",
            },
            body: JSON.stringify(input),
          });
        const leadId = body.data.id;
        for (
          const [status, expected] of [["COMPLETED", 409], ["QUALIFICATION", 200], [
            "NEGOTIATION",
            200,
          ], ["SCHEDULED", 400]] as const
        ) {
          const result = await change({ leadId, status });
          assert.equal(result.status, expected, await result.text());
          // Local Kong sets '*' on the wire; the adapter separately rejects unknown origins.
          assert.ok(
            ["*", "http://127.0.0.1:5173"].includes(
              result.headers.get("Access-Control-Allow-Origin")!,
            ),
          );
        }
        for (const token of [tokens.NONE, "invalid-token"]) {
          const result = await change({ leadId, status: "QUALIFICATION", role: "ADMIN" }, token);
          assert.equal(result.status, token === tokens.NONE ? 403 : 401);
          await result.text();
        }
        const scheduled = await change({
          leadId,
          status: "SCHEDULED",
          scheduledAt: "2026-12-01T09:00:00Z",
        });
        assert.equal(scheduled.status, 200, await scheduled.text());
      }
      for (
        const [token, expected] of [
          [undefined, 401],
          ["invalid-token", 401],
          [tokens.NONE, 403],
          [key, 401],
        ] as const
      ) {
        const response = await invoke({ ...input, role: "ADMIN" }, token);
        const body = await response.text();
        assert.equal(response.status, expected, body);
        assert.ok(!body.includes(key));
      }
      for (
        const body of [
          { ...input, role: "ADMIN" },
          { ...input, status: "COMPLETED" },
          { ...input, priority: "INVALID" },
          ...[
            ["NORMAL"],
            ["HIGH"],
            ["URGENT"],
            [],
            ["NORMAL", "HIGH"],
            null,
            {},
            { value: "NORMAL" },
            0,
            1,
            true,
            false,
            "",
            "normal",
            " NORMAL ",
          ]
            .map((priority) => ({ ...input, priority })),
          { ...input, customerId: "bad" },
          { ...input, description: "" },
          { ...input, source: "TELEGRAM" },
        ]
      ) {
        const response = await invoke(body, tokens.ADMIN);
        assert.equal(response.status, 400, await response.text());
      }
      const missing = await invoke({ ...input, customerId: crypto.randomUUID() }, tokens.ADMIN);
      assert.equal(missing.status, 404, await missing.text());
      const wrongMethod = await invoke(input, tokens.ADMIN, "GET");
      assert.equal(wrongMethod.status, 405, await wrongMethod.text());
      const rows = await admin.from("leads").select("id").eq("customer_id", customerId);
      assert.equal(rows.error, null);
      assert.equal(rows.data!.length, 2);
    }, [
      { name: "leads", run: () => admin.from("leads").delete().eq("customer_id", customerId) },
      { name: "customer", run: () => admin.from("customers").delete().eq("id", customerId) },
      ...users.flatMap(({ id, role }) => [
        { name: `profile ${role}`, run: () => admin.from("profiles").delete().eq("id", id) },
        {
          name: `Auth user ${role}`,
          run: async () => {
            const result = await admin.auth.admin.deleteUser(id);
            // A failed setup may not have created this preallocated user.
            return { error: result.error?.status === 404 ? null : result.error };
          },
        },
      ]),
    ]);
  },
});
