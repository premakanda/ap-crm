import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Messaging } from "../_shared/application/messaging.ts";
import type { IncomingService } from "../_shared/application/messaging.ts";
import { SupabaseMessagingStore } from "../_shared/infrastructure/supabase-messaging.ts";
const url = Deno.env.get("TEST_SUPABASE_URL");
if (url !== "http://127.0.0.1:54321") throw new Error("Local database required");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const server = createClient(url, Deno.env.get("TEST_SUPABASE_SERVICE_KEY")!, options);
const anon = createClient(url, Deno.env.get("TEST_SUPABASE_ANON_KEY")!, options);
Deno.test("Telegram contact SQL: atomic service claims, no CRM data, PENDING never resent and RPC denied to anon", async () => {
  const integration = "synthetic-contact-" + crypto.randomUUID();
  const first = String(Date.now());
  const keys = [first, String(Number(first) + 1), String(Number(first) + 2)];
  let owned = false, sends = 0;
  try {
    const before = await server.from("webhook_events").select("id").eq(
      "integration_key",
      integration,
    );
    assert.equal(before.error, null);
    assert.equal(before.data?.length, 0);
    owned = true;
    const store = new SupabaseMessagingStore(server);
    const messaging = new Messaging(store, {
      sendText: () => {
        sends++;
        return Promise.resolve({ outcome: "SENT", externalMessageId: "123" });
      },
    }, integration);
    const input: IncomingService = {
      eventId: keys[0],
      userId: "9990000001",
      chatId: "9990000001",
      messageId: "1",
      kind: "START",
    };
    const results = await Promise.all([
      messaging.service(input),
      messaging.service(input),
      messaging.service(input),
    ]);
    assert.equal(results.filter((result) => !result.duplicate).length, 1);
    assert.equal(sends, 1);
    const media = { ...input, eventId: keys[1], kind: "UNSUPPORTED" as const };
    await messaging.service(media);
    await messaging.service(media);
    assert.equal(sends, 2);
    const uncertain = new Messaging(store, {
      sendText: () => {
        sends++;
        return Promise.resolve({ outcome: "UNKNOWN" });
      },
    }, integration);
    await uncertain.service({ ...input, eventId: keys[2] });
    await uncertain.service({ ...input, eventId: keys[2] });
    assert.equal(sends, 3);
    const rows = await server.from("webhook_events").select("service_reply_status").eq(
      "integration_key",
      integration,
    );
    assert.equal(rows.error, null);
    assert.equal(rows.data?.length, 3);
    assert.equal(rows.data?.filter((row) => row.service_reply_status === "SENT").length, 2);
    assert.equal(rows.data?.filter((row) => row.service_reply_status === "PENDING").length, 1);
    for (const table of ["conversations", "customer_channels"]) {
      const result = await server.from(table).select("id").eq("integration_key", integration);
      assert.equal(result.error, null);
      assert.equal(result.data?.length, 0);
    }
    assert.ok(
      (await anon.rpc("reserve_telegram_service_reply", {
        p_integration_key: integration,
        p_event_id: keys[0],
        p_user_id: input.userId,
        p_chat_id: input.chatId,
        p_message_id: input.messageId,
        p_kind: input.kind,
      })).error,
    );
  } finally {
    if (owned) {
      const removed = await server.from("webhook_events").delete().eq("channel", "TELEGRAM").eq(
        "integration_key",
        integration,
      ).in("external_event_id", keys);
      assert.equal(removed.error, null, "Own service fixture cleanup failed");
    }
  }
});
