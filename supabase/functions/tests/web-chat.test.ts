import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Crm } from "../_shared/application/crm.ts";
import { WebChat } from "../_shared/application/web-chat.ts";
import { SearchKnowledge } from "../_shared/application/knowledge.ts";
import { SupabaseWebChatStore } from "../_shared/infrastructure/supabase-web-chat.ts";
import { SupabaseRepositories } from "../_shared/infrastructure/supabase-repositories.ts";
import { SupabaseWebsiteStore } from "../_shared/infrastructure/supabase-website.ts";
import { SupabaseKnowledgeSearch } from "../_shared/infrastructure/supabase-knowledge-search.ts";
import { MockEmbeddingProvider } from "../_shared/infrastructure/mock-embedding-provider.ts";
import { MockAIProvider } from "../_shared/infrastructure/mock-ai-provider.ts";
import {
  LeadNotifications,
  notificationRuntime,
} from "../_shared/infrastructure/lead-notifications.ts";
import { webChatHandler } from "../_shared/adapters/web-chat-http.ts";
import { telegramWebhookHandler } from "../_shared/adapters/messaging-http.ts";
import type { SendResult } from "../_shared/application/messaging.ts";
import {
  consultationDescription,
  leadDescription,
} from "../_shared/application/chat-description.ts";

const url = Deno.env.get("TEST_SUPABASE_URL");
if (url !== "http://127.0.0.1:54321") throw new Error("Only local synthetic testing is allowed");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const server = createClient(url, Deno.env.get("TEST_SUPABASE_SERVICE_KEY")!, options);
const anon = createClient(url, Deno.env.get("TEST_SUPABASE_ANON_KEY")!, options);
const employee = createClient(url, Deno.env.get("TEST_SUPABASE_ANON_KEY")!, options);
const checked = <T>(result: { data: T; error: unknown }): NonNullable<T> => {
  if (result.error || result.data == null) {
    throw new Error("Synthetic database check failed; details withheld");
  }
  return result.data as NonNullable<T>;
};

Deno.test("web consultation: isolation, RAG, confirmation, atomicity, notifications and access", async (t) => {
  const integration = "synthetic-web-" + crypto.randomUUID();
  const sessionIds: string[] = [];
  const ownedRecordIds: string[] = [];
  let leadIds: string[] = [];
  let conversations: string[] = [];
  let customers: string[] = [];
  const formKeys: string[] = [];
  const attempts: string[] = [];
  let outcome: SendResult = { outcome: "SENT", externalMessageId: "12345" };
  const notifications = new LeadNotifications(
    server,
    {
      sendText: (recipient, text) => {
        assert.equal(recipient, "999000000001");
        assert.ok(text.startsWith("Имя: Синтетический Клиент\nТелефон: +999"));
        assert.ok(text.includes("\nКомментарий: "));
        attempts.push(text);
        return Promise.resolve(outcome);
      },
    },
    "999000000001",
    () => {},
  );
  const mock = new MockAIProvider();
  let aiFails = false;
  const provider = {
    generate: (prompt: string) =>
      aiFails ? Promise.reject(new Error("private diagnostic")) : mock.generate(prompt),
  };
  const crm = new Crm(
    new SupabaseRepositories(server),
    { now: () => new Date().toISOString() },
    {
      next: () => {
        const id = crypto.randomUUID();
        ownedRecordIds.push(id);
        return id;
      },
    },
    new SupabaseWebsiteStore(server, integration),
    provider,
    notifications,
  );
  class TrackingStore extends SupabaseWebChatStore {
    override open(id: string, hash: string) {
      sessionIds.push(id);
      return super.open(id, hash);
    }
  }
  const chat = new WebChat(
    new TrackingStore(server, integration),
    provider,
    new SearchKnowledge(new SupabaseKnowledgeSearch(server), new MockEmbeddingProvider()),
    crm,
    notifications,
    () => {},
  );
  const quotas: string[] = [];
  const handler = webChatHandler({
    enabled: true,
    origins: ["http://localhost:5174"],
    chat,
    limit: (subject) => {
      quotas.push(subject);
      return Promise.resolve();
    },
    log: () => {},
  });
  const call = (
    path: string,
    body: unknown = {},
    token?: string,
    key = crypto.randomUUID(),
    origin = "http://localhost:5174",
  ) =>
    handler(
      new Request(url + "/functions/v1/api/v1/chat/" + path, {
        method: path === "history" ? "GET" : "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        ...(path === "history" ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const data = async (response: Response) => {
    assert.ok(response.ok);
    return (await response.json()).data;
  };
  try {
    assert.equal(
      checked(
        await server.from("web_chat_sessions").select("id").eq("integration_key", integration),
      ).length,
      0,
    );
    const a = await data(await call("sessions"));
    const b = await data(await call("sessions"));
    let draftId = "";
    let confirmedLead = "";
    await t.step(
      "forged token, foreign origin and injected identity are rejected before visitor quota",
      async () => {
        const count = quotas.length;
        assert.equal((await call("messages", { content: "test" })).status, 401);
        assert.equal(
          (await call("history", {}, a.sessionId + "." + b.token.split(".")[1])).status,
          401,
        );
        assert.equal(
          (await call("messages", { content: "test", conversationId: b.sessionId }, a.token))
            .status,
          400,
        );
        assert.equal(
          (await call("sessions", {}, undefined, crypto.randomUUID(), "http://localhost:5999"))
            .status,
          403,
        );
        assert.equal(quotas.length, count);
      },
    );
    await t.step(
      "actual pgvector RAG, automatic saved reply and concurrent duplicate",
      async () => {
        const fragment =
          checked(await server.from("knowledge_chunks").select("content").limit(1))[0].content;
        const key = crypto.randomUUID();
        const parallel = await Promise.all([
          call("messages", { content: fragment }, a.token, key),
          call("messages", { content: fragment }, a.token, key),
        ]);
        assert.ok(parallel.every((r) => r.status === 200 || r.status === 409));
        assert.ok(parallel.some((r) => r.status === 200));
        for (const response of parallel) await response.text();
        const replay = await data(await call("messages", { content: fragment }, a.token, key));
        assert.ok(replay.sources.length > 0);
        const history = await data(await call("history", {}, a.token));
        assert.equal(history.messages.length, 2);
        assert.equal(history.messages[0].direction, "INBOUND");
        assert.equal(history.messages[1].direction, "OUTBOUND");
        assert.equal(history.messages[1].content, replay.reply);
        assert.equal(
          (await call("messages", { content: fragment + " changed" }, a.token, key)).status,
          409,
        );
        assert.equal((await data(await call("history", {}, b.token))).messages.length, 0);
      },
    );
    await t.step(
      "AI outage produces a saved safe reply and does not expose diagnostics",
      async () => {
        aiFails = true;
        const result = await data(
          await call("messages", { content: "Синтетическая консультация" }, a.token),
        );
        assert.deepEqual(result.sources, []);
        assert.ok(!JSON.stringify(result).includes("private diagnostic"));
        aiFails = false;
      },
    );
    await t.step(
      "draft is read only, explicit consent and current consultation are required",
      async () => {
        const draft = await data(await call("lead-draft", {}, a.token));
        draftId = draft.draft.id;
        assert.ok(draft.draft.description.includes("Синтетическая консультация"));
        const ids = checked(
          await server.from("web_chat_sessions").select("conversation_id").in("id", sessionIds),
        ).map((r) => r.conversation_id);
        assert.equal(
          checked(await server.from("leads").select("id").in("conversation_id", ids)).length,
          0,
        );
        assert.equal(attempts.length, 0);
        const body = {
          draftId,
          confirmed: false,
          name: "Синтетический Клиент",
          phone: "+999000000001",
        };
        assert.equal((await call("lead-confirmation", body, a.token)).status, 400);
        assert.equal(
          (await call("lead-confirmation", { ...body, confirmed: true }, b.token)).status,
          409,
        );
        await data(await call("messages", { content: "Синтетическое уточнение" }, a.token));
        assert.equal(
          (await call("lead-confirmation", { ...body, confirmed: true }, a.token)).status,
          409,
        );
        draftId = (await data(await call("lead-draft", {}, a.token))).draft.id;
      },
    );
    await t.step(
      "failed confirmation transaction rolls back contact, lead and notification",
      async () => {
        const store = new SupabaseWebChatStore(server, integration);
        const { session, hash } = await chat.authenticate(a.token);
        const attempt = crypto.randomUUID();
        const reservation = await store.reserve(
          session,
          hash,
          crypto.randomUUID(),
          "CONFIRM",
          "a".repeat(64),
          null,
          attempt,
        );
        const draft = await store.draft(session, draftId);
        const leadId = crypto.randomUUID();
        ownedRecordIds.push(leadId);
        try {
          const result = await server.rpc("finish_web_chat", {
            p_session: session.id,
            p_operation: reservation.operationId,
            p_attempt: attempt,
            p_response: { accepted: true },
            p_reply: "Синтетическое подтверждение",
            p_draft: draftId,
            p_lead: {
              id: leadId,
              name: "Не сохранять",
              phone: "+999000000004",
              description: draft.description,
              priority: "INVALID",
              category: "UNKNOWN",
            },
          });
          assert.ok(result.error);
          assert.equal(checked(await server.from("leads").select("id").eq("id", leadId)).length, 0);
          assert.equal(
            checked(await server.from("webhook_events").select("id").eq("crm_lead_id", leadId))
              .length,
            0,
          );
          assert.equal(
            checked(
              await server.from("customers").select("name").eq("id", reservation.customerId)
                .single(),
            ).name,
            null,
          );
        } finally {
          await store.release(session, attempt);
        }
      },
    );
    await t.step("429 rejects the new operation without creating a session", async () => {
      const { BackendError } = await import("../_shared/domain/errors.ts");
      const guarded = webChatHandler({
        enabled: true,
        origins: ["http://localhost:5174"],
        chat,
        limit: () => Promise.reject(new BackendError("RATE_LIMITED", "Request limit exceeded")),
        log: () => {},
      });
      const count = sessionIds.length;
      const response = await guarded(
        new Request(url + "/api/v1/chat/sessions", {
          method: "POST",
          headers: { Origin: "http://localhost:5174", "Content-Type": "application/json" },
          body: "{}",
        }),
      );
      assert.equal(response.status, 429);
      assert.equal(response.headers.get("Retry-After"), "60");
      assert.equal(sessionIds.length, count);
    });
    await t.step(
      "confirmation saves one linked lead, all correspondence and one allowed notification",
      async () => {
        const body = {
          draftId,
          confirmed: true,
          name: "Синтетический Клиент",
          phone: "+999000000001",
        };
        const key = crypto.randomUUID();
        const result = await data(await call("lead-confirmation", body, a.token, key));
        confirmedLead = result.leadId;
        assert.equal(
          (await data(await call("lead-confirmation", body, a.token, key))).leadId,
          confirmedLead,
        );
        assert.equal(attempts.length, 1);
        const lead = checked(
          await server.from("leads").select("source,status,conversation_id").eq("id", confirmedLead)
            .single(),
        );
        assert.equal(lead.source, "WEBSITE");
        assert.equal(lead.status, "NEW");
        assert.ok(lead.conversation_id);
        const history = await data(await call("history", {}, a.token));
        assert.equal(history.messages.length, 8);
        assert.equal((await call("lead-confirmation", body, a.token)).status, 409);
      },
    );
    await t.step(
      "ordinary form uses the same CRM rules and notification, duplicates never resend",
      async () => {
        const key = crypto.randomUUID();
        formKeys.push(key);
        const input = {
          name: "Синтетический Клиент",
          phone: "+999000000002",
          comment: "Синтетическое отопление",
        };
        await crm.submitWebsiteLead(key, input);
        await crm.submitWebsiteLead(key, input);
        assert.equal(attempts.length, 2);
      },
    );
    await t.step(
      "Telegram FAILED and UNKNOWN cannot block leads or cause blind resend",
      async () => {
        for (const failure of ["FAILED", "UNKNOWN"] as const) {
          outcome = { outcome: failure };
          const key = crypto.randomUUID();
          formKeys.push(key);
          await crm.submitWebsiteLead(key, {
            name: "Синтетический Клиент",
            phone: "+999000000003",
            comment: "Синтетическая сантехника",
          });
          const id = checked(
            await server.from("webhook_events").select("crm_lead_id").eq("channel", "WEBSITE").eq(
              "integration_key",
              integration,
            ).eq("external_event_id", key).single(),
          ).crm_lead_id;
          const before = attempts.length;
          await notifications.created(id);
          assert.equal(attempts.length, before);
          const event = checked(
            await server.from("webhook_events").select("service_reply_status").eq(
              "channel",
              "LEAD_NOTIFICATION",
            ).eq("crm_lead_id", id).single(),
          );
          assert.equal(event.service_reply_status, failure === "UNKNOWN" ? "PENDING" : "FAILED");
          assert.ok(checked(await server.from("leads").select("id").eq("id", id)).length === 1);
        }
      },
    );
    await t.step("expired sessions and anon/authenticated RLS/RPC access are denied", async () => {
      checked(
        await server.from("web_chat_sessions").update({ expires_at: "2020-01-01T00:00:00Z" }).eq(
          "id",
          b.sessionId,
        ).select("id"),
      );
      assert.equal((await call("history", {}, b.token)).status, 401);
      const login = await employee.auth.signInWithPassword({
        email: Deno.env.get("TEST_STAFF_EMAIL")!,
        password: Deno.env.get("TEST_STAFF_PASSWORD")!,
      });
      assert.equal(login.error, null);
      for (const client of [anon, employee]) {
        for (const table of ["web_chat_sessions", "web_chat_requests"]) {
          assert.equal((await client.from(table).select("id")).error?.code, "42501");
          assert.equal(
            (await client.from(table).insert({ id: crypto.randomUUID() })).error?.code,
            "42501",
          );
          assert.equal(
            (await client.from(table).update({ id: crypto.randomUUID() }).eq("id", a.sessionId))
              .error?.code,
            "42501",
          );
          assert.equal(
            (await client.from(table).delete().eq("id", a.sessionId)).error?.code,
            "42501",
          );
        }
        assert.ok(
          (await client.rpc("open_web_chat", {
            p_id: crypto.randomUUID(),
            p_hash: "a".repeat(64),
            p_integration: integration,
          })).error,
        );
        assert.ok((await client.rpc("claim_lead_notification", { p_lead: confirmedLead })).error);
        const args: Record<string, Record<string, unknown>> = {
          reserve_web_chat: {
            p_session: a.sessionId,
            p_hash: "a".repeat(64),
            p_integration: integration,
            p_key: crypto.randomUUID(),
            p_kind: "MESSAGE",
            p_fingerprint: "b".repeat(64),
            p_content: "Синтетическое сообщение",
            p_attempt: crypto.randomUUID(),
          },
          finish_web_chat: {
            p_session: a.sessionId,
            p_operation: crypto.randomUUID(),
            p_attempt: crypto.randomUUID(),
            p_response: {},
          },
          release_web_chat: { p_session: a.sessionId, p_attempt: crypto.randomUUID() },
        };
        for (const [name, input] of Object.entries(args)) {
          assert.equal((await client.rpc(name, input)).error?.code, "42501");
        }
      }
    });
  } finally {
    const cleanupErrors: string[] = [];
    const clean = async (table: string, field: string, ids: string[]) => {
      if (!ids.length) return;
      try {
        if ((await server.from(table).delete().in(field, ids)).error) cleanupErrors.push(table);
      } catch {
        cleanupErrors.push(table);
      }
    };
    try {
      const rows = checked(
        await server.from("conversations").select("id,customer_id").eq(
          "integration_key",
          integration,
        ).in("external_chat_id", sessionIds),
      );
      conversations = rows.map((r) => r.id);
      customers = rows.map((r) => r.customer_id);
      const rowsLead = checked(
        await server.from("leads").select("id").in("customer_id", [
          ...customers,
          ...ownedRecordIds,
        ]),
      );
      leadIds = rowsLead.map((r) => r.id);
    } catch {
      cleanupErrors.push("fixture discovery");
    }
    await clean("webhook_events", "crm_lead_id", leadIds);
    await clean("web_chat_requests", "session_id", sessionIds);
    await clean("web_chat_sessions", "id", sessionIds);
    await clean("leads", "id", leadIds);
    await clean("messages", "conversation_id", conversations);
    await clean("conversations", "id", conversations);
    await clean("customers", "id", [...customers, ...ownedRecordIds]);
    try {
      await employee.auth.signOut();
    } catch {
      cleanupErrors.push("logout");
    }
    assert.deepEqual(cleanupErrors, [], "Own synthetic fixture cleanup failed");
  }
});

Deno.test("notifications-only webhook never starts a customer chat or sends service replies", async () => {
  let calls = 0;
  let quotas = 0;
  const credential = "synthetic-secret";
  const handler = telegramWebhookHandler({
    secret: credential,
    notificationsOnly: true,
    afterAuthentication: () => {
      quotas++;
      return Promise.resolve();
    },
    receive: () => {
      calls++;
      return Promise.resolve({ duplicate: false });
    },
    service: () => {
      calls++;
      return Promise.resolve({ duplicate: false });
    },
    log: () => {},
  });
  for (const message of [{ text: "/start" }, { voice: {} }, { text: "Синтетическое отопление" }]) {
    const response = await handler(
      new Request("http://localhost/telegram-webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": credential,
        },
        body: JSON.stringify({ update_id: 123, message }),
      }),
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.ignored, true);
  }
  const rejected = await handler(
    new Request("http://localhost/telegram-webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }),
  );
  assert.equal(rejected.status, 401);
  assert.equal(quotas, 3);
  assert.equal(calls, 0);
});

Deno.test("IR-1222: normalized draft keeps the latest clarification and complete Unicode", () => {
  const latest = "Последнее уточнение: заменить смеситель, а не котёл.";
  const description = consultationDescription([
    { direction: "INBOUND", content: "старый контекст ".repeat(220) },
    { direction: "OUTBOUND", content: "Не включать ответ AI в описание" },
    { direction: "INBOUND", content: " \n\t" + latest + "\u00a0 " },
  ]);
  assert.ok(description.endsWith(latest));
  assert.ok(description.length <= 2000);
  assert.equal(description, description.trim());
  assert.ok(!/\s{2}/u.test(description));
  assert.ok(!description.includes("Не включать"));
  assert.equal(leadDescription(description), description);
  const unicode = consultationDescription([{
    direction: "INBOUND",
    content: "😀" + "я".repeat(1999),
  }]);
  assert.equal(unicode, "я".repeat(1999));
  assert.equal(leadDescription(" \n Отопление\t и   вода \n"), "Отопление и вода");
  for (const invalid of [null, [], {}, 5, " ", "я".repeat(2001), "текст\u0000"]) {
    assert.throws(() => leadDescription(invalid));
  }
});

Deno.test("IR-1221/1222/1223: edited confirmation, normalized tail, guarded draft and allowed notification recipient", async () => {
  const integration = "synthetic-ir122-" + crypto.randomUUID();
  const sessions: string[] = [];
  const recordIds: string[] = [];
  const sent: string[] = [];
  const notices = new LeadNotifications(
    server,
    {
      sendText: (recipient, text) => {
        assert.equal(recipient, "999000000001");
        sent.push(text);
        return Promise.resolve({ outcome: "SENT", externalMessageId: String(9000 + sent.length) });
      },
    },
    "999000000001",
    () => {},
  );
  const mock = new MockAIProvider();
  const crm = new Crm(
    new SupabaseRepositories(server),
    { now: () => new Date().toISOString() },
    {
      next: () => {
        const id = crypto.randomUUID();
        recordIds.push(id);
        return id;
      },
    },
    undefined,
    mock,
  );
  class OwnStore extends SupabaseWebChatStore {
    override open(id: string, hash: string) {
      sessions.push(id);
      return super.open(id, hash);
    }
  }
  const store = new OwnStore(server, integration);
  const chat = new WebChat(
    store,
    mock,
    { execute: () => Promise.resolve([]) },
    crm,
    notices,
    () => {},
  );
  let quota = 0;
  const handler = webChatHandler({
    chat,
    enabled: true,
    origins: ["http://localhost:5174"],
    limit: () => {
      quota++;
      return Promise.resolve();
    },
    log: () => {},
  });
  const invoke = (action: string, input: unknown, token: string, key = crypto.randomUUID()) =>
    handler(
      new Request(url + "/api/v1/chat/" + action, {
        method: "POST",
        headers: {
          Origin: "http://localhost:5174",
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
          "Idempotency-Key": key,
        },
        body: JSON.stringify(input),
      }),
    );
  const result = async (r: Response) => {
    assert.equal(r.status, 200);
    return (await r.json()).data;
  };
  let ownConversations: string[] = [];
  let ownCustomers: string[] = [];
  let ownLeads: string[] = [];
  const cleanupErrors: string[] = [];
  try {
    assert.equal(
      checked(
        await server.from("web_chat_sessions").select("id").eq("integration_key", integration),
      ).length,
      0,
    );
    const a = await chat.open();
    const b = await chat.open();
    await result(await invoke("messages", { content: "Старое описание ".repeat(90) }, a.token));
    const last = "Последнее уточнение: установить смеситель.";
    await result(
      await invoke(
        "messages",
        { content: " \n" + "Контекст ".repeat(160) + "\t " + last + " \n" },
        a.token,
      ),
    );
    const draftA = (await result(await invoke("lead-draft", {}, a.token))).draft;
    assert.ok(draftA.description.endsWith(last));
    assert.ok(draftA.description.length <= 2000);
    assert.equal(draftA.description, draftA.description.trim());
    // Omitted description remains backward compatible and cannot conflict after trimming.
    const savedA = await result(
      await invoke("lead-confirmation", {
        draftId: draftA.id,
        confirmed: true,
        name: "Синтетический Клиент",
        phone: "+999000000021",
      }, a.token),
    );
    assert.equal(savedA.description, draftA.description);
    await result(await invoke("messages", { content: "Синтетическое отопление" }, b.token));
    const oldDraft = (await result(await invoke("lead-draft", {}, b.token))).draft;
    const base = {
      draftId: oldDraft.id,
      confirmed: true,
      name: "Синтетический Клиент",
      phone: "+999000000022",
      description: "Окончательный отредактированный текст",
    };
    assert.equal(
      (await invoke("lead-confirmation", { ...base, draftId: draftA.id }, b.token)).status,
      409,
    );
    await result(await invoke("messages", { content: "Ещё одно уточнение клиента" }, b.token));
    assert.equal((await invoke("lead-confirmation", base, b.token)).status, 409);
    const current = (await result(await invoke("lead-draft", {}, b.token))).draft;
    const body = { ...base, draftId: current.id };
    for (const description of [null, [], {}, 7, " ", "я".repeat(2001), "строка\u0000"]) {
      const before = quota;
      assert.equal(
        (await invoke("lead-confirmation", { ...body, description }, b.token)).status,
        400,
      );
      assert.equal(quota, before);
    }
    assert.equal(
      (await invoke("lead-confirmation", { ...body, confirmed: false }, b.token)).status,
      400,
    );
    // Updated SQL still rejects invalid final text transactionally.
    const auth = await chat.authenticate(b.token);
    const attempt = crypto.randomUUID();
    const reservation = await store.reserve(
      auth.session,
      auth.hash,
      crypto.randomUUID(),
      "CONFIRM",
      "a".repeat(64),
      null,
      attempt,
    );
    const invalidId = crypto.randomUUID();
    recordIds.push(invalidId);
    try {
      const invalid = await server.rpc("finish_web_chat", {
        p_session: auth.session.id,
        p_operation: reservation.operationId,
        p_attempt: attempt,
        p_response: {},
        p_reply: "Синтетический ответ",
        p_draft: current.id,
        p_lead: {
          id: invalidId,
          name: "Не сохранять",
          phone: "+999000000022",
          description: " ",
          priority: "NORMAL",
          category: "UNKNOWN",
        },
      });
      assert.equal(invalid.error?.code, "22023");
      assert.equal(checked(await server.from("leads").select("id").eq("id", invalidId)).length, 0);
      assert.equal(
        checked(
          await server.from("customers").select("name").eq("id", reservation.customerId).single(),
        ).name,
        null,
      );
    } finally {
      await store.release(auth.session, attempt);
    }
    const key = crypto.randomUUID();
    const saved = await result(
      await invoke(
        "lead-confirmation",
        { ...body, description: " \nОкончательный   отредактированный\tтекст " },
        b.token,
        key,
      ),
    );
    assert.equal(saved.description, body.description);
    assert.deepEqual(await result(await invoke("lead-confirmation", body, b.token, key)), saved);
    assert.equal(
      (await invoke("lead-confirmation", { ...body, description: "Другой текст" }, b.token, key))
        .status,
      409,
    );
    const leads = checked(
      await server.from("leads").select("id,description,conversation_id").in("id", [
        saved.leadId,
        savedA.leadId,
      ]),
    );
    assert.equal(leads.length, 2);
    assert.equal(leads.find((r) => r.id === saved.leadId)?.description, body.description);
    const confirmed = checked(
      await server.from("messages").select("content").eq(
        "conversation_id",
        auth.session.conversationId,
      ).eq("direction", "INBOUND"),
    );
    assert.ok(confirmed.some((r) => r.content === "Подтверждаю заявку: " + body.description));
    assert.equal(sent.length, 2);
    for (const lead of leads) {
      assert.ok(
        sent.some((text) => text.endsWith("\nКомментарий: " + lead.description)),
      );
    }
    assert.ok(
      sent.every((text) =>
        text.startsWith("Имя: Синтетический Клиент\nТелефон: +999") &&
        !text.includes("https://crm.example.invalid") && !text.includes("\nID:")
      ),
    );
    assert.equal(
      (await anon.rpc("finish_web_chat", {
        p_session: auth.session.id,
        p_operation: crypto.randomUUID(),
        p_attempt: crypto.randomUUID(),
        p_response: {},
      })).error?.code,
      "42501",
    );
    const login = await employee.auth.signInWithPassword({
      email: Deno.env.get("TEST_STAFF_EMAIL")!,
      password: Deno.env.get("TEST_STAFF_PASSWORD")!,
    });
    assert.equal(login.error, null);
    assert.equal(
      (await employee.rpc("finish_web_chat", {
        p_session: auth.session.id,
        p_operation: crypto.randomUUID(),
        p_attempt: crypto.randomUUID(),
        p_response: {},
      })).error?.code,
      "42501",
    );
  } finally {
    const clean = async (table: string, field: string, ids: string[]) => {
      if (!ids.length) return;
      try {
        if ((await server.from(table).delete().in(field, ids)).error) cleanupErrors.push(table);
      } catch {
        cleanupErrors.push(table);
      }
    };
    try {
      const rows = checked(
        await server.from("conversations").select("id,customer_id").eq(
          "integration_key",
          integration,
        ).in("external_chat_id", sessions),
      );
      ownConversations = rows.map((r) => r.id);
      ownCustomers = rows.map((r) => r.customer_id);
      ownLeads = checked(await server.from("leads").select("id").in("customer_id", ownCustomers))
        .map((r) => r.id);
    } catch {
      cleanupErrors.push("fixture discovery");
    }
    await clean("webhook_events", "crm_lead_id", ownLeads);
    await clean("web_chat_requests", "session_id", sessions);
    await clean("web_chat_sessions", "id", sessions);
    await clean("leads", "id", ownLeads);
    await clean("messages", "conversation_id", ownConversations);
    await clean("conversations", "id", ownConversations);
    await clean("customers", "id", [...ownCustomers, ...recordIds]);
    try {
      await employee.auth.signOut();
    } catch {
      cleanupErrors.push("logout");
    }
    assert.deepEqual(cleanupErrors, []);
  }
});

Deno.test("notification configuration failure cannot block registration or leak configuration", async () => {
  const lines: string[] = [];
  const previous = console.warn;
  console.warn = (line: string) => lines.push(line);
  try {
    for (const enabled of ["true", "invalid"]) {
      const notifications = notificationRuntime(
        server,
        (name) => name === "TELEGRAM_NOTIFICATIONS_ENABLED" ? enabled : undefined,
      );
      await assert.doesNotReject(() => notifications.created(crypto.randomUUID()));
    }
    assert.equal(lines.length, 2);
    assert.ok(
      lines.every((line) =>
        Object.keys(JSON.parse(line)).sort().join(",") === "code,requestId,status"
      ),
    );
  } finally {
    console.warn = previous;
  }
});
