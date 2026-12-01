import assert from "node:assert/strict";
import { websiteLeadHandler } from "../_shared/adapters/website-http.ts";
import { websiteSettings } from "../_shared/infrastructure/website-config.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { Crm } from "../_shared/application/crm.ts";
import { InMemoryRepositories } from "../_shared/infrastructure/in-memory.ts";
import type { Customer, Lead } from "../_shared/domain/models.ts";
import { MockAIProvider } from "../_shared/infrastructure/mock-ai-provider.ts";
import type { AIProvider } from "../_shared/application/ai-assistant.ts";
import { websiteInput } from "../_shared/application/website-input.ts";

const origin = "https://synthetic.example.invalid";
const valid = {
  name: "Синтетический Клиент",
  phone: "+999 (000) 000-001",
  comment: "Синтетическое обращение: отопление",
};

Deno.test("website required comment: existing Mock classification, UNKNOWN on failure and no contact data in prompt", async () => {
  const contact = { name: "Синтетическая Фамилия", phone: "+999000000002" };
  const prompts: string[] = [];
  const mock = new MockAIProvider();
  const provider: AIProvider = {
    generate: (prompt) => {
      prompts.push(prompt);
      return mock.generate(prompt);
    },
  };
  async function submit(input: Record<string, unknown>, ai: AIProvider = provider) {
    let saved: Lead | undefined;
    const crm = new Crm(new InMemoryRepositories(), { now: () => "2026-12-01T00:00:00Z" }, {
      next: () => crypto.randomUUID(),
    }, {
      submitOnce: (_key, _customer, lead) => {
        saved = lead;
        return Promise.resolve();
      },
    }, ai);
    const handler = websiteLeadHandler({
      enabled: true,
      origins: [origin],
      limit: () => Promise.resolve(),
      submit: (key, body) => crm.submitWebsiteLead(key, { ...body }),
      log: () => {},
    });
    assert.equal((await handler(request(input))).status, 202);
    assert.ok(saved);
    assert.equal(saved.source, "WEBSITE");
    assert.equal(saved.status, "NEW");
    return saved;
  }
  assert.throws(() => websiteInput(contact), /Invalid comment/);
  assert.throws(() => websiteInput({ ...contact, comment: "   " }), /Invalid comment/);
  assert.equal(prompts.length, 0);
  const heating = await submit({ ...contact, comment: "Синтетическое отопление" });
  assert.equal(heating.serviceCategory, "HEATING");
  assert.equal(heating.description, "Синтетическое отопление");
  assert.ok(
    prompts.every((prompt) => !prompt.includes(contact.name) && !prompt.includes(contact.phone)),
  );
  assert.equal(
    (await submit({ ...contact, comment: "Нужна консультация" })).serviceCategory,
    "UNKNOWN",
  );
  for (
    const ai of [
      { generate: () => Promise.reject(new Error("private diagnostic")) },
      { generate: () => Promise.resolve("invalid JSON") },
      { generate: () => new Promise<string>(() => {}) },
    ]
  ) {
    assert.equal(
      (await submit({ ...contact, comment: "Синтетическое отопление" }, ai)).serviceCategory,
      "UNKNOWN",
    );
  }
  assert.throws(() => websiteInput({ ...contact, service: "HEATING" }), /Unknown request field/);
  for (const comment of [null, 123, [], {}]) {
    assert.throws(() => websiteInput({ ...contact, comment }), /Invalid comment/);
  }
});
function request(
  body: unknown = valid,
  key: string = crypto.randomUUID(),
  path = "/api/v1/leads",
  method = "POST",
  source = origin,
) {
  return new Request("https://backend.example.invalid" + path, {
    method,
    headers: { Origin: source, "Content-Type": "application/json", "Idempotency-Key": key },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}
Deno.test("website API: CRM creation rules fix source/status, no fabricated staff and no public CRM read", async () => {
  const repository = new InMemoryRepositories();
  const stored: { customer: Customer; lead: Lead }[] = [];
  const crm = new Crm(repository, { now: () => "2026-12-01T00:00:00Z" }, {
    next: () => crypto.randomUUID(),
  }, {
    submitOnce: (_key, customer, lead) => {
      stored.push({ customer, lead });
      return Promise.resolve();
    },
  }, new MockAIProvider());
  const handler = websiteLeadHandler({
    enabled: true,
    origins: [origin],
    limit: () => Promise.resolve(),
    submit: (key, input) => crm.submitWebsiteLead(key, { ...input }),
    log: () => {},
  });
  const result = await handler(request());
  assert.equal(result.status, 202);
  const answer = await result.json();
  assert.deepEqual(answer.data, { accepted: true });
  assert.equal(stored[0].customer.phone, "+999000000001");
  assert.equal(stored[0].lead.source, "WEBSITE");
  assert.equal(stored[0].lead.status, "NEW");
  assert.equal(stored[0].lead.serviceCategory, "HEATING");
  assert.equal(stored[0].lead.priority, "NORMAL");
  const text = JSON.stringify(answer);
  assert.ok(
    !text.includes(stored[0].customer.id) && !text.includes(stored[0].lead.id) &&
      !text.includes(valid.name),
  );
  assert.equal((await handler(request(undefined, undefined, "/api/v1/leads", "GET"))).status, 405);
  assert.equal(
    (await handler(request(undefined, undefined, "/api/v1/customers", "GET"))).status,
    404,
  );
  assert.equal(stored.length, 1);
});
Deno.test("website API: invalid input, method/origin/body/key and forbidden fields never spend quota or call CRM", async () => {
  let limits = 0, actions = 0;
  const handler = websiteLeadHandler({
    enabled: true,
    origins: [origin],
    limit: () => {
      limits++;
      return Promise.resolve();
    },
    submit: () => {
      actions++;
      return Promise.resolve();
    },
    log: () => {},
  });
  for (
    const input of [
      null,
      [],
      {},
      { ...valid, name: " " },
      { ...valid, name: ["a"] },
      { ...valid, phone: "123" },
      { ...valid, phone: null },
      { ...valid, phone: "+999abc" },
      { ...valid, comment: "a".repeat(2001) },
      { ...valid, comment: "\u0000" },
      { ...valid, service: ["HEATING"] },
      { ...valid, service: "INVALID" },
      { ...valid, service: null },
      { ...valid, source: "CRM" },
      { ...valid, status: "COMPLETED" },
      { ...valid, role: "ADMIN" },
      { ...valid, agreed_price: 1 },
    ]
  ) {
    assert.equal((await handler(request(input))).status, 400);
  }
  assert.equal((await handler(request(valid, "invalid"))).status, 400);
  assert.equal(
    (await handler(request(valid, undefined, "/api/v1/leads?name=synthetic"))).status,
    400,
  );
  assert.equal(
    (await handler(request(valid, undefined, undefined, undefined, "https://evil.example.invalid")))
      .status,
    403,
  );
  assert.equal(
    (await handler(
      new Request("https://backend.example.invalid/api/v1/leads", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "text/plain" },
        body: "a",
      }),
    )).status,
    400,
  );
  assert.equal(
    (await handler(
      new Request("https://backend.example.invalid/api/v1/leads", {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: '"' + "a".repeat(8200) + '"',
      }),
    )).status,
    400,
  );
  assert.equal(limits, 0);
  assert.equal(actions, 0);
});
Deno.test("website API: isolated quota limits requests, fail closed and safe preflight/disabled defaults", async () => {
  let hits = 0, actions = 0;
  const handler = websiteLeadHandler({
    enabled: true,
    origins: [origin],
    limit: () => {
      if (++hits > 2) throw new BackendError("RATE_LIMITED", "Request limit exceeded");
      return Promise.resolve();
    },
    submit: () => {
      actions++;
      return Promise.resolve();
    },
    log: () => {},
  });
  const preflight = await handler(
    new Request("https://backend.example.invalid/api/v1/leads", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,idempotency-key",
      },
    }),
  );
  assert.equal(preflight.status, 204);
  assert.equal(hits, 0);
  assert.equal((await handler(request())).status, 202);
  assert.equal((await handler(request())).status, 202);
  const limited = await handler(request());
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.equal(actions, 2);
  const disabled = websiteLeadHandler({
    enabled: false,
    origins: [],
    limit: () => {
      throw new Error();
    },
    submit: () => {
      throw new Error();
    },
    log: () => {},
  });
  assert.equal((await disabled(request())).status, 404);
  assert.equal(websiteSettings(() => undefined).enabled, false);
  assert.throws(
    () =>
      websiteSettings((key) =>
        ({
          WEBSITE_API_ENABLED: "true",
          APP_ENV: "production",
          WEBSITE_INTEGRATION_KEY: "synthetic",
          WEBSITE_ALLOWED_ORIGINS: "https://*.example.invalid",
        })[key]
      ),
    /configuration/,
  );
  const unavailable = websiteLeadHandler({
    enabled: true,
    origins: [origin],
    limit: () => Promise.reject(new BackendError("UNAVAILABLE", "private diagnostic")),
    submit: () => {
      throw new Error();
    },
    log: () => {},
  });
  const failed = await unavailable(request());
  assert.equal(failed.status, 503);
  assert.ok(!(await failed.text()).includes("private diagnostic"));
});
