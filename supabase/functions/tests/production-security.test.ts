import assert from "node:assert/strict";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
import {
  authenticatedQuotas,
  protectEndpoint,
  requestLimit,
  safeErrorLog,
} from "../_shared/adapters/production-security.ts";
import { corsOrigins } from "../_shared/infrastructure/security-runtime.ts";
import { configuredAIProvider } from "../_shared/infrastructure/ai-provider-config.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { aiAssistantHandler } from "../_shared/adapters/ai-assistant-http.ts";
import { telegramWebhookHandler } from "../_shared/adapters/messaging-http.ts";

Deno.test("production CORS is exact and fail closed; preflight and foreign origins cannot call handler", async () => {
  const env = (origin: string) => (name: string) => name === "APP_ENV" ? "production" : origin;
  for (
    const origin of [
      "",
      "*",
      "https://*.example.com",
      "http://crm.example.com",
      "https://crm.example.com/path",
      "https://localhost",
    ]
  ) {
    assert.throws(() => corsOrigins(env(origin)), /CORS/);
  }
  const allowed = corsOrigins(env("https://crm.example.com"));
  let calls = 0;
  const handler = browserCors(async () => {
    calls++;
    return Response.json({ ok: true });
  }, allowed);
  for (const origin of ["http://127.0.0.1:5173", "https://crm.example.com.evil.example"]) {
    assert.equal(
      (await handler(
        new Request("https://backend.example", { method: "POST", headers: { Origin: origin } }),
      )).status,
      403,
    );
  }
  const headers = { Origin: "https://crm.example.com" };
  assert.equal(
    (await handler(new Request("https://backend.example", { method: "OPTIONS", headers }))).status,
    204,
  );
  assert.equal(calls, 0);
  const response = await handler(
    new Request("https://backend.example", { method: "POST", headers }),
  );
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), headers.Origin);
  assert.equal(calls, 1);
});
Deno.test("shared quota hashes subjects and returns 429/Retry-After; errors fail closed without leaking", async () => {
  let actions = 0;
  let consumed = 0;
  const logs: unknown[] = [];
  const guard = () =>
    requestLimit(
      (key, limit) => {
        assert.match(key, /^[a-f0-9]{64}$/);
        assert.equal(limit, 2);
        return Promise.resolve(++consumed <= 2);
      },
      "synthetic-staff-subject",
      2,
    );
  const handler = protectEndpoint(
    async () => {
      await guard();
      actions++;
      return Response.json({ ok: true });
    },
    (entry) => logs.push(entry),
  );
  const invoke = () => handler(new Request("https://backend.example", { method: "POST" }));
  assert.equal((await invoke()).status, 200);
  assert.equal((await invoke()).status, 200);
  const limited = await invoke();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.equal(limited.headers.get("Cache-Control"), "no-store");
  assert.equal(actions, 2);
  for (
    const error of [
      new BackendError("UNAVAILABLE", "private diagnostics"),
      new Error("private diagnostics"),
    ]
  ) {
    const failed = await protectEndpoint(
      async () => {
        await Promise.reject(error);
        actions++;
        return new Response();
      },
      (entry) => logs.push(entry),
    )(new Request("https://backend.example", { method: "POST" }));
    assert.equal(failed.status, error instanceof BackendError ? 503 : 500);
    assert.ok(!(await failed.text()).includes("private diagnostics"));
  }
  assert.equal(actions, 2);
  assert.ok(!JSON.stringify(logs).includes("synthetic-staff"));
});
Deno.test("staff quota exceptions survive HTTP mapping and default/external AI cannot cause outbound traffic", async () => {
  const id = crypto.randomUUID();
  let invoked = 0;
  const handler = protectEndpoint(
    aiAssistantHandler({
      authenticate: () =>
        Promise.reject(new BackendError("RATE_LIMITED", "Request limit exceeded")),
      suggest: () => {
        invoked++;
        throw new Error();
      },
      log: () => {},
    }),
  );
  const response = await handler(
    new Request("https://backend.example", {
      method: "POST",
      headers: { Authorization: "Bearer synthetic", "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: id }),
    }),
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.equal(invoked, 0);
  assert.equal(configuredAIProvider(() => undefined).constructor.name, "MockAIProvider");
  assert.throws(() => configuredAIProvider(() => "external"), /External AI is disabled/);
});
Deno.test("safe logging discards untrusted extra fields, identifiers and exception messages", () => {
  let line = "";
  const event = {
    requestId: "private input",
    code: "private diagnostics",
    status: 999,
    email: "synthetic@example.invalid",
    token: ["syn", "thetic"].join(""),
    body: "private request",
  };
  safeErrorLog(event, (value) => line = value);
  const result = JSON.parse(line);
  assert.deepEqual(Object.keys(result).sort(), ["code", "requestId", "status"]);
  assert.equal(result.code, "INTERNAL");
  assert.equal(result.status, 500);
  assert.ok(
    !line.includes("private") && !line.includes("example.invalid") && !line.includes("synthetic"),
  );
});

Deno.test("IR-1101 staff: denied credentials and roles cannot exhaust authenticated quotas", async () => {
  const counters = new Map<string, number>();
  const limits: number[] = [];
  let unavailable = false;
  const quotas = authenticatedQuotas("ai-assistant", (key, limit) => {
    if (unavailable) {
      return Promise.reject(new BackendError("UNAVAILABLE", "Request guard unavailable"));
    }
    limits.push(limit);
    const count = (counters.get(key) || 0) + 1;
    counters.set(key, count);
    return Promise.resolve(count <= limit);
  });
  const id = crypto.randomUUID();
  let actions = 0;
  const handler = protectEndpoint(aiAssistantHandler({
    authenticate: (token) => {
      if (token === "bad") {
        return Promise.reject(new BackendError("UNAUTHORIZED", "Authentication is required"));
      }
      if (token === "no-profile") {
        return Promise.reject(new BackendError("FORBIDDEN", "Staff access is required"));
      }
      const actor = token === "wrong-role" ? { id, role: "INVALID" } : { id, role: "MANAGER" };
      return quotas.actor(actor as Parameters<typeof quotas.actor>[0]);
    },
    suggest: () => {
      actions++;
      return Promise.resolve({
        summary: "Synthetic",
        category: "UNKNOWN",
        priority: "NORMAL",
        suggestedReply: "Synthetic reply",
      });
    },
    log: () => {},
  }));
  const invoke = (token?: string) =>
    handler(
      new Request("https://backend.example", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ conversationId: id }),
      }),
    );
  // More denied requests than the global staff quota (120).
  const denied = [[undefined, 401], ["bad", 401], ["no-profile", 403], [
    "wrong-role",
    403,
  ]] as const;
  for (let i = 0; i < 132; i++) {
    const [token, expected] = denied[i % denied.length];
    assert.equal((await invoke(token)).status, expected);
  }
  assert.equal(counters.size, 0);
  assert.equal(actions, 0);
  for (let i = 0; i < 10; i++) assert.equal((await invoke("valid")).status, 200);
  const limited = await invoke("valid");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.equal(actions, 10);
  assert.deepEqual(new Set(limits), new Set([120, 10]));
  unavailable = true;
  const failed = await invoke("valid");
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get("Retry-After"), "60");
  assert.equal(actions, 10);
});

Deno.test("IR-1101 webhook: invalid secrets do not spend global quota; valid requests stay bounded", async () => {
  const counters = new Map<string, number>();
  const limits: number[] = [];
  let globalKey = "";
  const quotas = authenticatedQuotas("telegram-webhook", (key, limit) => {
    limits.push(limit);
    if (limit === 240) globalKey = key;
    const count = (counters.get(key) || 0) + 1;
    counters.set(key, count);
    return Promise.resolve(count <= limit);
  });
  const secret = ["synthetic", "webhook"].join("-");
  let actions = 0;
  const handler = protectEndpoint(telegramWebhookHandler({
    secret,
    afterAuthentication: quotas.webhook,
    receive: async (input) => {
      await quotas.sender("synthetic-integration", input.userId);
      actions++;
      return { duplicate: false };
    },
    log: () => {},
  }));
  const invoke = (
    supplied?: string,
    body = JSON.stringify({
      update_id: 1,
      message: {
        message_id: 1,
        text: "Synthetic",
        chat: { id: 123, type: "private" },
        from: { id: 123, is_bot: false },
      },
    }),
  ) =>
    handler(
      new Request("https://backend.example", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(supplied ? { "X-Telegram-Bot-Api-Secret-Token": supplied } : {}),
        },
        body,
      }),
    );
  for (let i = 0; i < 245; i++) {
    assert.equal((await invoke(i % 2 ? "wrong-secret" : undefined, "invalid JSON")).status, 401);
  }
  assert.equal(counters.size, 0);
  assert.equal((await invoke(secret)).status, 200);
  assert.equal(actions, 1);
  assert.deepEqual(limits, [240, 30]);
  // Existing sender limit remains 30; authenticated malformed input remains rejected.
  assert.equal((await invoke(secret, "invalid JSON")).status, 400);
  counters.set(globalKey, 239);
  assert.equal((await invoke(secret)).status, 200);
  const limited = await invoke(secret);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.equal(actions, 2);
});
