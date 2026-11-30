import assert from "node:assert/strict";
import { Crm } from "../_shared/application/crm.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import type { Actor, LeadStatus, Message } from "../_shared/domain/models.ts";
import { transitionLead } from "../_shared/domain/rules.ts";
import { InMemoryRepositories } from "../_shared/infrastructure/in-memory.ts";
import { createLeadHandler } from "../_shared/adapters/create-lead-http.ts";
import { withFixtureCleanup } from "./fixture-cleanup.ts";

const actor: Actor = { id: "10000000-0000-0000-0000-000000000001", role: "ADMIN" };
function fixture() {
  const repositories = new InMemoryRepositories();
  const crm = new Crm(repositories, { now: () => "2026-11-30T12:00:00Z" }, {
    next: () => crypto.randomUUID(),
  });
  return { repositories, crm };
}
function rejects(code: string) {
  return (error: unknown) => error instanceof BackendError && error.code === code;
}

Deno.test("customer creation and lookup preserve nullable fields", async () => {
  const { crm, repositories } = fixture();
  const customer = await crm.createCustomer({});
  assert.equal(customer.name, null);
  assert.equal((await crm.findCustomer(customer.id))?.id, customer.id);
  assert.equal(await crm.findCustomer(crypto.randomUUID()), null);
  const identity = { channel: "TELEGRAM", integrationKey: "bot", externalId: "synthetic-1" };
  repositories.channelCustomers.set(JSON.stringify(identity), customer.id);
  assert.equal((await crm.findCustomerByChannel(identity))?.id, customer.id);
});

Deno.test("conversation identity scopes and validation", async () => {
  const { crm } = fixture();
  const customer = await crm.createCustomer({ name: "Synthetic" });
  const input = {
    customerId: customer.id,
    channel: "TELEGRAM",
    integrationKey: "bot-a",
    externalChatId: "1",
  };
  const conversation = await crm.createConversation(input);
  assert.equal(
    (await crm.findConversationByChannel({
      channel: "TELEGRAM",
      integrationKey: "bot-a",
      externalId: "1",
    }))?.id,
    conversation.id,
  );
  await assert.rejects(crm.createConversation(input), rejects("CONFLICT"));
  await crm.createConversation({ ...input, integrationKey: "bot-b" });
  await assert.rejects(
    crm.createConversation({ ...input, externalChatId: undefined }),
    rejects("VALIDATION"),
  );
  await assert.rejects(
    crm.createConversation({ ...input, customerId: crypto.randomUUID() }),
    rejects("NOT_FOUND"),
  );
});

Deno.test("messages are idempotent under concurrent retries and reject identity conflicts", async () => {
  const { crm, repositories } = fixture();
  const customer = await crm.createCustomer({});
  const conversation = await crm.createConversation({
    customerId: customer.id,
    channel: "TELEGRAM",
    integrationKey: "bot",
    externalChatId: "1",
  });
  const input = {
    conversationId: conversation.id,
    direction: "INBOUND" as const,
    authorType: "CUSTOMER" as const,
    authorProfileId: null,
    content: "Synthetic text",
    externalMessageId: "1",
    deliveryStatus: null,
  };
  const saved = await Promise.all(Array.from({ length: 10 }, () => crm.saveMessage(input)));
  assert.equal(new Set(saved.map((message) => message.id)).size, 1);
  assert.equal(repositories.messageStore.rows.size, 1);
  const formatted = "  Synthetic text\n";
  assert.equal(
    (await crm.saveMessage({
      ...input,
      externalMessageId: "2",
      content: formatted,
    })).content,
    formatted,
  );
  await assert.rejects(crm.saveMessage({ ...input, content: "Changed" }), rejects("CONFLICT"));
  await assert.rejects(
    crm.saveMessage({ ...input, externalMessageId: null }),
    rejects("VALIDATION"),
  );
  await assert.rejects(
    crm.saveMessage({ ...input, deliveryStatus: "SENT" }),
    rejects("VALIDATION"),
  );
});

Deno.test("all lead transition pairs match the approved matrix", () => {
  const statuses: LeadStatus[] = [
    "NEW",
    "QUALIFICATION",
    "NEGOTIATION",
    "SCHEDULED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
  ];
  const allowed = new Set([
    "NEW:QUALIFICATION",
    "NEW:CANCELLED",
    "QUALIFICATION:NEGOTIATION",
    "QUALIFICATION:CANCELLED",
    "NEGOTIATION:SCHEDULED",
    "NEGOTIATION:QUALIFICATION",
    "NEGOTIATION:CANCELLED",
    "SCHEDULED:IN_PROGRESS",
    "SCHEDULED:NEGOTIATION",
    "SCHEDULED:CANCELLED",
    "IN_PROGRESS:COMPLETED",
    "IN_PROGRESS:CANCELLED",
  ]);
  for (const from of statuses) {
    for (const to of statuses) {
      const lead = {
        id: crypto.randomUUID(),
        customerId: crypto.randomUUID(),
        source: "CRM",
        description: "Synthetic",
        priority: "NORMAL" as const,
        status: from,
        scheduledAt: "2026-12-01T12:00:00Z",
        completedAt: "2026-12-01T13:00:00Z",
        createdAt: "2026-11-30T12:00:00Z",
        updatedAt: "2026-11-30T12:00:00Z",
      };
      if (allowed.has(from + ":" + to)) assert.equal(transitionLead(lead, to, {}).status, to);
      else assert.throws(() => transitionLead(lead, to, {}), rejects("CONFLICT"));
    }
  }
});

Deno.test("scheduled and completed dates, lead permissions and optimistic concurrency", async () => {
  const { crm, repositories } = fixture();
  const customer = await crm.createCustomer({});
  const lead = await crm.createLead(actor, { customerId: customer.id, description: "Synthetic" });
  await crm.changeLeadStatus(actor, lead.id, "QUALIFICATION");
  await crm.changeLeadStatus(actor, lead.id, "NEGOTIATION");
  await assert.rejects(crm.changeLeadStatus(actor, lead.id, "SCHEDULED"), rejects("VALIDATION"));
  await assert.rejects(
    crm.changeLeadStatus(actor, lead.id, "SCHEDULED", { scheduledAt: "2026-02-30T12:00:00Z" }),
    rejects("VALIDATION"),
  );
  await crm.changeLeadStatus(actor, lead.id, "SCHEDULED", { scheduledAt: "2026-12-01T12:00:00Z" });
  await crm.changeLeadStatus(actor, lead.id, "IN_PROGRESS");
  await assert.rejects(crm.changeLeadStatus(actor, lead.id, "COMPLETED"), rejects("VALIDATION"));
  await crm.changeLeadStatus(actor, lead.id, "COMPLETED", { completedAt: "2026-12-01T13:00:00Z" });
  await assert.rejects(
    async () => await repositories.leads.update(lead, lead.updatedAt),
    rejects("CONFLICT"),
  );
  await assert.rejects(
    crm.createLead({ ...actor, role: "INVALID" as Actor["role"] }, {
      customerId: customer.id,
      description: "Synthetic",
    }),
    rejects("FORBIDDEN"),
  );
});

Deno.test("closing and reopening clear closedAt, repeated operations are safe", async () => {
  const { crm } = fixture();
  const customer = await crm.createCustomer({});
  const conversation = await crm.createConversation({
    customerId: customer.id,
    channel: "TELEGRAM",
    integrationKey: "bot",
    externalChatId: "1",
  });
  const closed = await crm.closeConversation(actor, conversation.id);
  assert.equal(closed.status, "CLOSED");
  assert.ok(closed.closedAt);
  assert.equal((await crm.closeConversation(actor, conversation.id)).closedAt, closed.closedAt);
  const open = await crm.reopenConversation(actor, conversation.id);
  assert.equal(open.status, "OPEN");
  assert.equal(open.closedAt, null);
});

Deno.test("HTTP authentication, role spoofing, validation and safe errors", async () => {
  const { crm } = fixture();
  const customer = await crm.createCustomer({});
  const logs: unknown[] = [];
  let calls = 0;
  const handler = createLeadHandler({
    authenticate: (token) => {
      if (token === "unprofiled") throw new BackendError("FORBIDDEN", "Staff access is required");
      if (token !== "valid") throw new BackendError("UNAUTHORIZED", "Authentication is required");
      return Promise.resolve(actor);
    },
    createLead: (staff, input) => {
      calls++;
      return crm.createLead(staff, input);
    },
    log: (event) => logs.push(event),
  });
  const request = (body: unknown, token?: string) =>
    new Request("http://localhost/create-lead", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
  const input = { customerId: customer.id, description: "Synthetic" };
  assert.equal((await handler(request(input))).status, 401);
  assert.equal((await handler(request(input, "bad"))).status, 401);
  assert.equal((await handler(request(input, "unprofiled"))).status, 403);
  assert.equal((await handler(request({ ...input, role: "ADMIN" }, "valid"))).status, 400);
  assert.equal((await handler(request({ ...input, customerId: "bad" }, "valid"))).status, 400);
  assert.equal(
    (await handler(request({ ...input, description: "x".repeat(17000) }, "valid"))).status,
    400,
  );
  assert.equal((await handler(request(input, "valid"))).status, 201);
  assert.equal(calls, 1);
  const failing = createLeadHandler({
    authenticate: () => {
      throw new Error("synthetic-sensitive-detail");
    },
    createLead: (staff, value) => crm.createLead(staff, value),
    log: (event) => logs.push(event),
  });
  const failure = await failing(request(input, "valid"));
  assert.equal(failure.status, 500);
  assert.ok(!(await failure.text()).includes("synthetic-sensitive-detail"));
  assert.ok(!JSON.stringify(logs).includes("synthetic-sensitive-detail"));
  assert.ok(!JSON.stringify(logs).includes(customer.id));
});

Deno.test("invalid message structures are rejected", async () => {
  const { crm } = fixture();
  const customer = await crm.createCustomer({});
  const conversation = await crm.createConversation({
    customerId: customer.id,
    channel: "OTHER",
    integrationKey: "test",
  });
  await assert.rejects(
    crm.saveMessage({
      conversationId: conversation.id,
      direction: "OUTBOUND",
      authorType: "STAFF",
      authorProfileId: null,
      content: "Synthetic",
      externalMessageId: null,
      deliveryStatus: "PENDING",
    } as Omit<Message, "id" | "createdAt" | "updatedAt" | "channel">),
    rejects("VALIDATION"),
  );
});

Deno.test("HTTP priority rejects invalid types and values before calling the use case", async () => {
  const { crm } = fixture();
  const customer = await crm.createCustomer({});
  let calls = 0;
  const handler = createLeadHandler({
    authenticate: () => Promise.resolve(actor),
    createLead: (staff, input) => {
      calls++;
      return crm.createLead(staff, input);
    },
    log: () => {},
  });
  const invoke = (priority: unknown) =>
    handler(
      new Request("http://localhost/create-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer valid" },
        body: JSON.stringify({ customerId: customer.id, description: "Synthetic", priority }),
      }),
    );
  for (
    const priority of [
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
      "INVALID",
    ]
  ) {
    const response = await invoke(priority);
    assert.equal(response.status, 400, JSON.stringify(priority));
    assert.equal((await response.json()).error.code, "VALIDATION");
    assert.equal(calls, 0, "Invalid priority must not call the use case");
  }
  for (const priority of [undefined, "NORMAL", "HIGH", "URGENT"]) {
    const response = await invoke(priority);
    assert.equal(response.status, 201);
    assert.equal((await response.json()).data.priority, priority ?? "NORMAL");
  }
  assert.equal(calls, 4);
});

Deno.test("fixture cleanup attempts all steps and preserves test and deletion failures", async () => {
  for (const phase of ["setup", "assertion"]) {
    const primary = new Error(`Synthetic ${phase} failure`);
    const attempted: string[] = [];
    await assert.rejects(
      withFixtureCleanup(() => Promise.reject(primary), [
        {
          name: "child",
          run: () => {
            attempted.push("child");
            return Promise.resolve({ error: { message: "synthetic-sensitive-detail" } });
          },
        },
        {
          name: "parent",
          run: () => {
            attempted.push("parent");
            throw new Error("synthetic-sensitive-detail");
          },
        },
        {
          name: "auth",
          run: () => {
            attempted.push("auth");
            return Promise.resolve({ error: null });
          },
        },
      ]),
      (error: unknown) => {
        assert.ok(error instanceof AggregateError);
        assert.equal(error.errors[0], primary);
        assert.equal(error.errors.length, 3);
        assert.ok(
          !error.errors.slice(1).some((failure) =>
            failure.message.includes("synthetic-sensitive-detail")
          ),
        );
        return true;
      },
    );
    assert.deepEqual(attempted, ["child", "parent", "auth"]);
  }
  await assert.rejects(
    withFixtureCleanup(async () => {}, [
      { name: "parent", run: () => Promise.resolve({ error: "synthetic" }) },
    ]),
    AggregateError,
  );
  await withFixtureCleanup(async () => {}, [
    { name: "parent", run: () => Promise.resolve({ error: null }) },
  ]);
});
