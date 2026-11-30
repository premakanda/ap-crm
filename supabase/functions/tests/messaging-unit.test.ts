import assert from "node:assert/strict";
import {
  Messaging,
  type MessagingStore,
  type Reply,
  type SendResult,
} from "../_shared/application/messaging.ts";
import { TelegramAdapter } from "../_shared/infrastructure/telegram-adapter.ts";
import {
  parseTelegramText,
  sendMessageHandler,
  telegramWebhookHandler,
} from "../_shared/adapters/messaging-http.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import type { Actor } from "../_shared/domain/models.ts";
import {
  requireSyntheticTelegram,
  syntheticIntegrationKey,
  syntheticWebhookSecret,
} from "./telegram-fixture-safety.ts";

const actor: Actor = { id: crypto.randomUUID(), role: "MANAGER" };
const webhookSecret = ["synthetic", "webhook"].join("-");

Deno.test("Telegram integration settings reject arbitrary connections and unverified direct runs", () => {
  const valid = {
    integrationKey: syntheticIntegrationKey,
    secret: syntheticWebhookSecret,
    verified: "1",
  };
  requireSyntheticTelegram(valid);
  for (
    const invalid of [
      { ...valid, integrationKey: "aquaprema-telegram-primary" },
      { ...valid, integrationKey: "synthetic-other" },
      { ...valid, secret: "wrong" },
      { ...valid, verified: undefined },
      { ...valid, verified: "0" },
      {},
    ]
  ) assert.throws(() => requireSyntheticTelegram(invalid), /verified synthetic/);
});
function update() {
  return {
    update_id: 1,
    message: {
      message_id: 2,
      chat: { id: 123, type: "private" },
      from: { id: 123, is_bot: false },
      text: "  Synthetic\n",
    },
  };
}
function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/test", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

Deno.test("Telegram parser accepts only valid private text and preserves content", () => {
  assert.deepEqual(parseTelegramText(update()), {
    eventId: "1",
    userId: "123",
    chatId: "123",
    messageId: "2",
    content: "  Synthetic\n",
  });
  for (
    const body of [
      { update_id: 2, callback_query: {} },
      { update_id: 2, edited_message: update().message },
      { update_id: 2, message: { ...update().message, chat: { id: -1, type: "group" } } },
      { update_id: 2, message: { ...update().message, text: undefined, photo: [] } },
      { update_id: 2, message: { ...update().message, from: { id: 123, is_bot: true } } },
    ]
  ) assert.equal(parseTelegramText(body), null);
  for (
    const body of [
      { update_id: "1" },
      { update_id: -1 },
      { update_id: Number.MAX_SAFE_INTEGER + 1 },
      { update_id: 1, message: [] },
      { update_id: 1, message: { ...update().message, text: ["hello"] } },
      { update_id: 1, message: { ...update().message, text: " " } },
      { update_id: 1, message: { ...update().message, text: "x".repeat(4097) } },
      { update_id: 1, message: { ...update().message, from: { id: 124, is_bot: false } } },
      { update_id: 1, message: { ...update().message, message_id: 0 } },
    ]
  ) assert.throws(() => parseTelegramText(body), BackendError);
});

Deno.test("webhook authenticates before parsing, bounds size and ignores unsupported updates", async () => {
  let calls = 0;
  const logs: unknown[] = [];
  const handler = telegramWebhookHandler({
    secret: webhookSecret,
    receive: () => {
      calls++;
      return Promise.resolve({ duplicate: false });
    },
    log: (event) => logs.push(event),
  });
  const headers = { "X-Telegram-Bot-Api-Secret-Token": webhookSecret };
  for (const supplied of ["", "wrong", "x".repeat(257)]) {
    assert.equal(
      (await handler(request(update(), { "X-Telegram-Bot-Api-Secret-Token": supplied }))).status,
      401,
    );
  }
  assert.equal((await handler(request({ update_id: 2, callback_query: {} }, headers))).status, 200);
  assert.equal(calls, 0);
  assert.equal((await handler(request({ padding: "x".repeat(65537) }, headers))).status, 400);
  assert.equal(
    (await handler(request(update(), { ...headers, "Content-Type": "text/plain" }))).status,
    400,
  );
  assert.equal(
    (await handler(
      new Request("http://localhost", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: "{",
      }),
    )).status,
    400,
  );
  assert.equal((await handler(new Request("http://localhost"))).status, 405);
  assert.equal(calls, 0);
  assert.equal((await handler(request(update(), headers))).status, 200);
  assert.equal(calls, 1);
  assert.ok(!JSON.stringify(logs).includes(webhookSecret));
});

Deno.test("send-message authenticates staff and rejects role spoofing and invalid input before use case", async () => {
  let calls = 0;
  const handler = sendMessageHandler({
    authenticate: (token) => {
      if (token === "no-profile") throw new BackendError("FORBIDDEN", "Staff access is required");
      if (token !== "valid") throw new BackendError("UNAUTHORIZED", "Authentication is required");
      return Promise.resolve(actor);
    },
    send: () => {
      calls++;
      return Promise.resolve({});
    },
    log: () => {},
  });
  const input = {
    requestId: crypto.randomUUID(),
    conversationId: crypto.randomUUID(),
    content: "Synthetic",
  };
  for (const [token, status] of [[undefined, 401], ["bad", 401], ["no-profile", 403]] as const) {
    assert.equal(
      (await handler(request(input, token ? { Authorization: "Bearer " + token } : {}))).status,
      status,
    );
  }
  for (
    const bad of [
      { ...input, role: "ADMIN" },
      { ...input, content: [] },
      { ...input, content: null },
      { ...input, content: "" },
      { ...input, requestId: "bad" },
      { ...input, conversationId: "bad" },
      { ...input, content: "x".repeat(32769) },
    ]
  ) {
    assert.equal((await handler(request(bad, { Authorization: "Bearer valid" }))).status, 400);
  }
  assert.equal(calls, 0);
  assert.equal((await handler(request(input, { Authorization: "Bearer valid" }))).status, 200);
  assert.equal(calls, 1);
});

Deno.test("TelegramAdapter sends plain text once and classifies confirmed versus uncertain results", async () => {
  let calls = 0;
  const transport: typeof fetch = (_url, init) => {
    calls++;
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), { chat_id: "123", text: "  Synthetic\n" });
    assert.ok(init?.signal);
    assert.equal(init?.redirect, "error");
    return Promise.resolve(
      Response.json({ ok: true, result: { message_id: 42, chat: { id: 123, type: "private" } } }),
    );
  };
  assert.deepEqual(
    await new TelegramAdapter("synthetic", transport).sendText("123", "  Synthetic\n"),
    { outcome: "SENT", externalMessageId: "42" },
  );
  assert.equal(calls, 1);
  for (const status of [400, 401, 403, 429, 500, 502]) {
    let count = 0;
    const send: typeof fetch = () => {
      count++;
      return Promise.resolve(
        Response.json(
          { ok: false, error_code: status, description: "synthetic-sensitive-detail" },
          { status },
        ),
      );
    };
    assert.deepEqual(await new TelegramAdapter("synthetic", send).sendText("123", "Synthetic"), {
      outcome: status < 500 ? "FAILED" : "UNKNOWN",
    });
    assert.equal(count, 1);
  }
  for (
    const result of [{ ok: true, result: { message_id: 0 } }, {
      ok: true,
      result: { message_id: 1, chat: { id: 999, type: "private" } },
    }, { ok: false, error_code: 400 }]
  ) {
    const send: typeof fetch = () => Promise.resolve(Response.json(result));
    assert.deepEqual(await new TelegramAdapter("synthetic", send).sendText("123", "Synthetic"), {
      outcome: "UNKNOWN",
    });
  }
  for (
    const send of [
      (() => Promise.resolve(new Response("invalid"))) as typeof fetch,
      (() => Promise.reject(new Error("synthetic-token-in-url"))) as typeof fetch,
      (() => Promise.reject(new DOMException("timeout", "TimeoutError"))) as typeof fetch,
    ]
  ) {
    assert.deepEqual(await new TelegramAdapter("synthetic", send).sendText("123", "Synthetic"), {
      outcome: "UNKNOWN",
    });
  }
});

Deno.test("outgoing reservations prevent blind resend for SENT, FAILED, UNKNOWN and thrown transport errors", async () => {
  for (const outcome of ["SENT", "FAILED", "UNKNOWN", "THROW", "STORAGE_FAILURE"] as const) {
    const rows = new Map<string, Reply>();
    let calls = 0;
    const store: MessagingStore = {
      receive: () => Promise.resolve({ duplicate: false }),
      reserve: (_key, _actor, input) => {
        const existing = rows.get(input.requestId);
        if (existing) return Promise.resolve({ ...existing, created: false });
        const reply: Reply = {
          created: true,
          messageId: input.requestId,
          chatId: "123",
          deliveryStatus: "PENDING",
          externalMessageId: null,
        };
        rows.set(reply.messageId, reply);
        return Promise.resolve({ ...reply });
      },
      finish: (id, result) => {
        if (outcome === "STORAGE_FAILURE") throw new Error("synthetic-storage-failure");
        rows.get(id)!.deliveryStatus = result.outcome;
        rows.get(id)!.externalMessageId = result.outcome === "SENT"
          ? result.externalMessageId
          : null;
        return Promise.resolve();
      },
    };
    const provider = {
      sendText: (): Promise<SendResult> => {
        calls++;
        if (outcome === "THROW") throw new Error("synthetic");
        return Promise.resolve(
          outcome === "SENT" || outcome === "STORAGE_FAILURE"
            ? { outcome: "SENT", externalMessageId: "42" }
            : { outcome },
        );
      },
    };
    const messaging = new Messaging(store, provider, "synthetic");
    const input = {
      requestId: crypto.randomUUID(),
      conversationId: crypto.randomUUID(),
      content: "Synthetic",
    };
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => messaging.send(actor, input)),
    );
    assert.equal(calls, 1);
    assert.equal(
      results.filter((r) => r.status === "rejected").length,
      outcome === "STORAGE_FAILURE" ? 1 : 0,
    );
    const repeated = await messaging.send(actor, input);
    assert.equal(
      repeated.deliveryStatus,
      outcome === "SENT" ? "SENT" : outcome === "FAILED" ? "FAILED" : "PENDING",
    );
    assert.equal(calls, 1);
    await assert.rejects(
      messaging.send({ ...actor, role: "INVALID" as Actor["role"] }, input),
      BackendError,
    );
  }
});
