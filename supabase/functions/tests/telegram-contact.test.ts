import assert from "node:assert/strict";
import { Messaging, telegramTextOnly, telegramWelcome } from "../_shared/application/messaging.ts";
import type {
  IncomingService,
  MessagingStore,
  ServiceReservation,
} from "../_shared/application/messaging.ts";
import { telegramWebhookHandler } from "../_shared/adapters/messaging-http.ts";

Deno.test("Telegram contact: start/media separate from text, secret/rate guard and duplicate replies", async () => {
  const reservations = new Map<string, ServiceReservation>();
  const sent: string[] = [], received: string[] = [];
  let globalChecks = 0, senderChecks = 0;
  const store: MessagingStore = {
    receive: (_integration, input) => {
      received.push(input.content);
      return Promise.resolve({ duplicate: false });
    },
    reserve: () => {
      throw new Error("Staff send not used for service replies");
    },
    finish: () => {
      throw new Error("CRM messages must not be written for service events");
    },
    reserveService: (_integration, input) => {
      const existing = reservations.get(input.eventId);
      if (existing) return Promise.resolve({ ...existing, created: false });
      const reservation = {
        reservationId: input.eventId,
        created: true,
        deliveryStatus: "PENDING" as const,
      };
      reservations.set(input.eventId, reservation);
      return Promise.resolve(reservation);
    },
    finishService: (id) => {
      reservations.get(id)!.deliveryStatus = "SENT";
      return Promise.resolve();
    },
  };
  const messaging = new Messaging(store, {
    sendText: (_chat, content) => {
      sent.push(content);
      return Promise.resolve({ outcome: "SENT", externalMessageId: "123" });
    },
  }, "synthetic-contact");
  const secret = ["synthetic", "contact", "secret"].join("-");
  const handler = telegramWebhookHandler({
    secret,
    afterAuthentication: () => {
      globalChecks++;
      return Promise.resolve();
    },
    service: (input) => {
      senderChecks++;
      return messaging.service(input);
    },
    receive: (input) => {
      senderChecks++;
      return messaging.receive(input);
    },
    log: () => {},
  });
  const identity = {
    message_id: 1,
    chat: { id: 123, type: "private" },
    from: { id: 123, is_bot: false },
  };
  const invoke = (id: number, message: object, credential = secret) =>
    handler(
      new Request("http://localhost/telegram-webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": credential,
        },
        body: JSON.stringify({ update_id: id, message: { ...identity, ...message } }),
      }),
    );
  assert.equal((await invoke(1, { text: "/start" }, "wrong")).status, 401);
  assert.equal(globalChecks, 0);
  for (
    const response of await Promise.all([
      invoke(1, { text: "/start" }),
      invoke(1, { text: "/start" }),
    ])
  ) assert.equal(response.status, 200);
  assert.deepEqual(sent, [telegramWelcome]);
  const media = [{ voice: {} }, { photo: [{}] }, { video: {} }, { document: {} }, { sticker: {} }, {
    location: {},
  }];
  for (let i = 0; i < media.length; i++) {
    assert.equal((await invoke(2 + i, media[i])).status, 200);
    assert.equal((await invoke(2 + i, media[i])).status, 200);
  }
  assert.equal(sent.length, 1 + media.length);
  assert.ok(sent.slice(1).every((text) => text === telegramTextOnly));
  assert.equal(received.length, 0);
  assert.equal((await invoke(20, { text: "Синтетическое отопление" })).status, 200);
  assert.deepEqual(received, ["Синтетическое отопление"]);
  assert.equal(senderChecks, globalChecks);
});
Deno.test("Telegram service: unknown send outcome is never retried on webhook redelivery", async () => {
  let claimed = false, sends = 0;
  const input: IncomingService = {
    eventId: "1",
    userId: "123",
    chatId: "123",
    messageId: "1",
    kind: "START",
  };
  const store: MessagingStore = {
    receive: () => {
      throw new Error();
    },
    reserve: () => {
      throw new Error();
    },
    finish: () => {
      throw new Error();
    },
    reserveService: () => {
      const created = !claimed;
      claimed = true;
      return Promise.resolve({ reservationId: "1", created, deliveryStatus: "PENDING" });
    },
    finishService: () => {
      throw new Error("UNKNOWN must stay PENDING");
    },
  };
  const messaging = new Messaging(store, {
    sendText: () => {
      sends++;
      return Promise.resolve({ outcome: "UNKNOWN" });
    },
  }, "synthetic-contact");
  assert.equal((await messaging.service(input)).duplicate, false);
  assert.equal((await messaging.service(input)).duplicate, true);
  assert.equal(sends, 1);
});
