import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Messaging } from "../_shared/application/messaging.ts";
import { SupabaseMessagingStore } from "../_shared/infrastructure/supabase-messaging.ts";
import { TelegramAdapter } from "../_shared/infrastructure/telegram-adapter.ts";
import { sendMessageHandler } from "../_shared/adapters/messaging-http.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { withFixtureCleanup } from "./fixture-cleanup.ts";
import {
  requireSyntheticTelegram,
  syntheticIntegrationKey,
  SyntheticTelegramFixtures,
  syntheticWebhookSecret,
} from "./telegram-fixture-safety.ts";

async function settleAll<T>(promises: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(promises);
  return results.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

Deno.test("Telegram local webhook and PostgreSQL: concurrent dedup, rollback, authorization and safe outgoing dispatch", async () => {
  const url = Deno.env.get("TEST_SUPABASE_URL");
  const service = Deno.env.get("TEST_SUPABASE_SERVICE_KEY");
  const anon = Deno.env.get("TEST_SUPABASE_ANON_KEY");
  if (!url || !service || !anon || !/^http:\/\/(?:127\.0\.0\.1|localhost):54321$/.test(url)) {
    throw new Error("Local stack required");
  }
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const client = createClient(url, service, options);
  const store = new SupabaseMessagingStore(client);
  requireSyntheticTelegram({
    integrationKey: Deno.env.get("TEST_TELEGRAM_INTEGRATION_KEY"),
    secret: Deno.env.get("TEST_TELEGRAM_WEBHOOK_SECRET"),
    verified: Deno.env.get("TEST_TELEGRAM_SYNTHETIC_VERIFIED"),
  });
  const integrationKey = syntheticIntegrationKey;
  const webhookSecret = syntheticWebhookSecret;
  const userId = String(Math.floor(Math.random() * 1e12) + 1e12);
  const eventId = String(Math.floor(Math.random() * 1e12) + 1e12);
  const ownChatIds = [userId, String(Number(userId) + 1)];
  const ownEventIds = [
    eventId,
    String(Number(eventId) + 1),
    String(Number(eventId) + 2),
    String(Number(eventId) + 3),
  ];
  const rollbackCustomer = crypto.randomUUID();
  const rollbackConversation = crypto.randomUUID();
  const users = ["ADMIN", "MANAGER", "NONE"].map((role) => ({ role, id: crypto.randomUUID() }));
  const replyIds = Array.from({ length: 5 }, () => crypto.randomUUID());
  let nextReply = 0;
  const fixtures = new SyntheticTelegramFixtures(client, ownChatIds, ownEventIds, replyIds);
  const request = (body: unknown, headers: Record<string, string> = {}) =>
    new Request(url + "/functions/v1/send-message", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const invokeWebhook = (body: unknown, secret = webhookSecret) =>
    fetch(
      url + "/functions/v1/telegram-webhook",
      request(body, { "X-Telegram-Bot-Api-Secret-Token": secret }),
    );
  await withFixtureCleanup(async () => {
    await fixtures.acquire();
    await fixtures.assertUnusedIds(rollbackCustomer, users.map((user) => user.id));
    const tokens: Record<string, string> = {};
    for (const { role, id } of users) {
      const email = id + "@sprint04.invalid";
      const password = crypto.randomUUID() + crypto.randomUUID();
      const created = await client.auth.admin.createUser({
        id,
        email,
        password,
        email_confirm: true,
        user_metadata: { role: "ADMIN" },
      });
      assert.equal(created.error, null);
      assert.equal(created.data.user!.id, id);
      fixtures.record("auth.users", id);
      if (role !== "NONE") {
        assert.equal(
          (await client.from("profiles").insert({ id, role, display_name: "Synthetic " + role }))
            .error,
          null,
        );
        fixtures.record("profiles", id);
      }
      const auth: ReturnType<typeof createClient> = createClient(url, anon, options);
      const signed = await auth.auth.signInWithPassword({ email, password });
      assert.equal(signed.error, null);
      tokens[role] = signed.data.session!.access_token;
    }
    const update = {
      update_id: Number(eventId),
      message: {
        message_id: 1,
        from: { id: Number(userId), is_bot: false },
        chat: { id: Number(userId), type: "private" },
        text: "  Synthetic private text\n",
      },
    };
    const denied = await invokeWebhook(update, "invalid");
    assert.equal(denied.status, 401, await denied.text());
    const responses = await settleAll(
      Array.from({ length: 10 }, () =>
        invokeWebhook(update).then(async (response) => ({
          status: response.status,
          body: await response.json(),
        }))),
    );
    assert.ok(responses.every((response) => response.status === 200), JSON.stringify(responses));
    assert.equal(responses.filter((r) => r.body.data.duplicate === false).length, 1);
    const channel = await client.from("customer_channels").select("id,customer_id").eq(
      "integration_key",
      integrationKey,
    ).eq("external_user_id", userId).single();
    assert.equal(channel.error, null);
    const customerId = channel.data!.customer_id;
    fixtures.record("customers", customerId);
    fixtures.record("customer_channels", channel.data!.id);
    const conversation = await client.from("conversations").select("id").eq(
      "integration_key",
      integrationKey,
    ).eq("external_chat_id", userId).single();
    assert.equal(conversation.error, null);
    const conversationId = conversation.data!.id;
    fixtures.record("conversations", conversationId);
    // A second run must refuse this occupied namespace and clean up none of our records.
    const blocked = new SyntheticTelegramFixtures(client, ownChatIds, ownEventIds, replyIds);
    await assert.rejects(withFixtureCleanup(() => blocked.acquire(), blocked.cleanup()));
    const preserved = await client.from("customer_channels").select("id").eq("id", channel.data!.id)
      .single();
    assert.equal(preserved.error, null);
    assert.equal(preserved.data!.id, channel.data!.id);
    const inbound = await client.from("messages").select("id,content").eq(
      "conversation_id",
      conversationId,
    );
    assert.equal(inbound.error, null);
    assert.equal(inbound.data!.length, 1);
    assert.equal(inbound.data![0].content, update.message.text);
    const processed = await client.from("webhook_events").select("status").eq(
      "integration_key",
      integrationKey,
    ).eq("external_event_id", eventId).single();
    assert.equal(processed.error, null);
    assert.equal(processed.data!.status, "PROCESSED");

    assert.equal(
      (await client.from("conversations").update({
        status: "CLOSED",
        closed_at: new Date().toISOString(),
      }).eq("id", conversationId)).error,
      null,
    );
    const reopened = await invokeWebhook({
      ...update,
      update_id: Number(eventId) + 1,
      message: { ...update.message, message_id: 2, text: "New synthetic" },
    });
    assert.equal(reopened.status, 200, await reopened.text());
    const reopenedRow = await client.from("conversations").select("status,closed_at").eq(
      "id",
      conversationId,
    ).single();
    assert.equal(reopenedRow.error, null);
    assert.deepEqual(reopenedRow.data, { status: "OPEN", closed_at: null });
    const conflict = await invokeWebhook({
      ...update,
      message: { ...update.message, text: "Changed" },
    });
    assert.equal(conflict.status, 409, await conflict.text());
    const ignored = await invokeWebhook({
      update_id: Number(eventId) + 2,
      message: { ...update.message, chat: { id: -10, type: "group" } },
    });
    assert.equal(ignored.status, 200);
    assert.equal((await ignored.json()).data.ignored, true);
    const noEvent = await client.from("webhook_events").select("id").eq(
      "integration_key",
      integrationKey,
    ).eq("external_event_id", String(Number(eventId) + 2));
    assert.equal(noEvent.error, null);
    assert.deepEqual(noEvent.data, []);

    // Deliberate identity inconsistency fails after event and customer/channel creation.
    assert.equal(
      (await client.from("customers").insert({ id: rollbackCustomer, name: "Synthetic rollback" }))
        .error,
      null,
    );
    fixtures.record("customers", rollbackCustomer);
    assert.equal(
      (await client.from("conversations").insert({
        id: rollbackConversation,
        customer_id: rollbackCustomer,
        channel: "TELEGRAM",
        integration_key: integrationKey,
        external_chat_id: ownChatIds[1],
      })).error,
      null,
    );
    fixtures.record("conversations", rollbackConversation);
    const before = await client.from("customers").select("id", { count: "exact", head: true });
    assert.equal(before.error, null);
    const failed = await invokeWebhook({
      ...update,
      update_id: Number(eventId) + 3,
      message: {
        ...update.message,
        from: { id: Number(ownChatIds[1]), is_bot: false },
        chat: { id: Number(ownChatIds[1]), type: "private" },
      },
    });
    assert.equal(failed.status, 409, await failed.text());
    const after = await client.from("customers").select("id", { count: "exact", head: true });
    assert.equal(after.error, null);
    assert.equal(after.count, before.count);
    const noChannel = await client.from("customer_channels").select("id").eq(
      "integration_key",
      integrationKey,
    ).eq("external_user_id", ownChatIds[1]);
    assert.equal(noChannel.error, null);
    assert.deepEqual(noChannel.data, []);
    const rolledEvent = await client.from("webhook_events").select("id").eq(
      "integration_key",
      integrationKey,
    ).eq("external_event_id", ownEventIds[3]);
    assert.equal(rolledEvent.error, null);
    assert.deepEqual(rolledEvent.data, []);

    const manager = users.find((user) => user.role === "MANAGER")!;
    const actor = { id: manager.id, role: "MANAGER" as const };
    for (const outcome of ["SENT", "FAILED", "UNKNOWN"] as const) {
      let calls = 0;
      const transport: typeof fetch = () => {
        calls++;
        return outcome === "SENT"
          ? Promise.resolve(
            Response.json({
              ok: true,
              result: { message_id: 100 + calls, chat: { id: Number(userId), type: "private" } },
            }),
          )
          : outcome === "FAILED"
          ? Promise.resolve(Response.json({ ok: false, error_code: 403 }, { status: 403 }))
          : Promise.reject(new Error("synthetic-response-lost"));
      };
      const messaging = new Messaging(
        store,
        new TelegramAdapter("synthetic", transport),
        integrationKey,
      );
      const handler = sendMessageHandler({
        authenticate: () => Promise.resolve(actor),
        send: (staff, input) => messaging.send(staff, input),
        log: () => {},
      });
      const input = {
        requestId: replyIds[nextReply++],
        conversationId,
        content: "Synthetic " + outcome,
      };
      const replies = await settleAll(
        Array.from(
          { length: 6 },
          () =>
            handler(request(input, { Authorization: "Bearer synthetic" })).then(async (
              response,
            ) => ({
              status: response.status,
              body: await response.json(),
            })),
        ),
      );
      assert.ok(replies.every((result) => result.status === 200), JSON.stringify(replies));
      assert.equal(calls, 1);
      const retry = await handler(request(input, { Authorization: "Bearer synthetic" }));
      assert.equal(
        (await retry.json()).data.deliveryStatus,
        outcome === "UNKNOWN" ? "PENDING" : outcome,
      );
      assert.equal(calls, 1);
      const row = await client.from("messages").select("delivery_status,external_message_id").eq(
        "id",
        input.requestId,
      ).single();
      assert.equal(row.error, null);
      assert.equal(row.data!.delivery_status, outcome === "UNKNOWN" ? "PENDING" : outcome);
      assert.equal(row.data!.external_message_id, outcome === "SENT" ? "101" : null);
      await assert.rejects(messaging.send(actor, { ...input, content: "Changed" }), BackendError);
    }

    // Exercise the real send endpoint with already-reserved IDs: no real Telegram egress.
    for (const role of ["ADMIN", "MANAGER"]) {
      const staff = users.find((user) => user.role === role)!;
      const input = {
        requestId: replyIds[nextReply++],
        conversationId,
        content: "Synthetic reserved reply",
      };
      await store.reserve(
        integrationKey,
        { id: staff.id, role: role as "ADMIN" | "MANAGER" },
        input,
      );
      const response: Response = await fetch(
        url + "/functions/v1/send-message",
        request(input, { apikey: anon, Authorization: "Bearer " + tokens[role] }),
      );
      assert.equal(response.status, 200);
      assert.equal((await response.json()).data.deliveryStatus, "PENDING");
    }
    for (
      const [token, status] of [[undefined, 401], ["invalid", 401], [service, 401], [
        tokens.NONE,
        403,
      ]] as const
    ) {
      const response: Response = await fetch(
        url + "/functions/v1/send-message",
        request({}, { apikey: anon, ...(token ? { Authorization: "Bearer " + token } : {}) }),
      );
      const body: string = await response.text();
      assert.equal(response.status, status, body);
      assert.ok(!body.includes(service));
    }
    const malformed = await fetch(
      url + "/functions/v1/send-message",
      request({ role: "ADMIN" }, { apikey: anon, Authorization: "Bearer " + tokens.ADMIN }),
    );
    assert.equal(malformed.status, 400, await malformed.text());
    const leads = await client.from("leads").select("id").eq("customer_id", customerId);
    assert.equal(leads.error, null);
    assert.deepEqual(leads.data, []);
    const publicClient = createClient(url, anon, options);
    const forbidden = await publicClient.rpc("receive_telegram_text", {
      p_integration_key: integrationKey,
      p_event_id: eventId,
      p_user_id: userId,
      p_chat_id: userId,
      p_message_id: "1",
      p_content: "Synthetic",
    });
    assert.ok(forbidden.error);
  }, fixtures.cleanup());
});
