import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Crm } from "../_shared/application/crm.ts";
import { SupabaseRepositories } from "../_shared/infrastructure/supabase-repositories.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { withFixtureCleanup } from "./fixture-cleanup.ts";

const url = Deno.env.get("TEST_SUPABASE_URL");
const key = Deno.env.get("TEST_SUPABASE_SERVICE_KEY");

Deno.test("PostgreSQL fixtures are removed after injected setup and assertion failures", async () => {
  if (!url || !key || !/^http:\/\/(?:127\.0\.0\.1|localhost):54321$/.test(url)) {
    throw new Error("Integration tests require the local stack");
  }
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  for (const phase of ["setup", "assertion"]) {
    const customerId = crypto.randomUUID();
    const conversationId = crypto.randomUUID();
    const failure = new Error(`Synthetic ${phase} failure`);
    await assert.rejects(
      withFixtureCleanup(async () => {
        const customer = await client.from("customers").insert({
          id: customerId,
          name: "Synthetic cleanup",
        });
        assert.equal(customer.error, null);
        if (phase === "setup") throw failure;
        const conversation = await client.from("conversations").insert({
          id: conversationId,
          customer_id: customerId,
          channel: "OTHER",
          integration_key: "synthetic-cleanup",
        });
        assert.equal(conversation.error, null);
        throw failure;
      }, [
        {
          name: "conversation",
          run: () => client.from("conversations").delete().eq("id", conversationId),
        },
        { name: "customer", run: () => client.from("customers").delete().eq("id", customerId) },
      ]),
      (error: unknown) => {
        assert.ok(error instanceof AggregateError);
        assert.deepEqual(error.errors, [failure]);
        return true;
      },
    );
    for (const [table, id] of [["customers", customerId], ["conversations", conversationId]]) {
      const rows = await client.from(table).select("id").eq("id", id);
      assert.equal(rows.error, null);
      assert.deepEqual(rows.data, []);
    }
  }
});

Deno.test({
  name: "PostgreSQL repository integration: scenarios, concurrency and message idempotency",
  fn: async () => {
    if (!url || !key || !/^http:\/\/(?:127\.0\.0\.1|localhost):54321$/.test(url)) {
      throw new Error("Integration tests require the local stack");
    }
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const repositories = new SupabaseRepositories(client);
    const customerId = crypto.randomUUID();
    const conversationId = crypto.randomUUID();
    const fixtureIds = [customerId, conversationId];
    const crm = new Crm(repositories, { now: () => new Date().toISOString() }, {
      next: () => fixtureIds.shift() ?? crypto.randomUUID(),
    });
    await withFixtureCleanup(async () => {
      const customer = await crm.createCustomer({ name: "Synthetic Sprint03" });
      const actor = await repositories.findById("10000000-0000-0000-0000-000000000001");
      assert.ok(actor);
      assert.equal(
        (await crm.findCustomerByChannel({
          channel: "TELEGRAM",
          integrationKey: "synthetic-bot",
          externalId: "synthetic-user-1",
        }))?.id,
        "20000000-0000-0000-0000-000000000001",
      );
      assert.equal((await crm.findCustomer(customer.id))?.name, customer.name);
      const conversation = await crm.createConversation({
        customerId: customer.id,
        channel: "TELEGRAM",
        integrationKey: "synthetic-sprint03",
        externalChatId: crypto.randomUUID(),
      });
      assert.equal(conversation.id, conversationId);
      assert.equal((await crm.findConversation(conversation.id))?.id, conversation.id);
      assert.equal(
        (await crm.findConversationByChannel({
          channel: "TELEGRAM",
          integrationKey: conversation.integrationKey,
          externalId: conversation.externalChatId!,
        }))?.id,
        conversation.id,
      );
      const input = {
        conversationId: conversation.id,
        direction: "INBOUND" as const,
        authorType: "CUSTOMER" as const,
        authorProfileId: null,
        content: "Synthetic",
        externalMessageId: "synthetic-1",
        deliveryStatus: null,
      };
      // Settle every write before assertions and cleanup, including a failed retry.
      const messages = await Promise.allSettled(
        Array.from({ length: 4 }, () => crm.saveMessage(input)),
      );
      const ids = messages.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value.id;
      });
      assert.equal(new Set(ids).size, 1);
      await assert.rejects(
        crm.saveMessage({ ...input, content: "Changed" }),
        (error: unknown) => error instanceof BackendError && error.code === "CONFLICT",
      );
      const lead = await crm.createLead(actor, {
        customerId: customer.id,
        description: "Synthetic lead",
      });
      await crm.changeLeadStatus(actor, lead.id, "QUALIFICATION");
      const negotiated = await crm.changeLeadStatus(actor, lead.id, "NEGOTIATION");
      const updates = await Promise.allSettled([
        repositories.leads.update(
          { ...negotiated, status: "QUALIFICATION" },
          negotiated.updatedAt,
        ),
        repositories.leads.update({ ...negotiated, status: "CANCELLED" }, negotiated.updatedAt),
      ]);
      assert.equal(updates.filter((result) => result.status === "fulfilled").length, 1);
      const closed = await crm.closeConversation(actor, conversation.id);
      assert.ok(closed.closedAt);
      assert.equal((await crm.reopenConversation(actor, conversation.id)).closedAt, null);
    }, [
      { name: "leads", run: () => client.from("leads").delete().eq("customer_id", customerId) },
      {
        name: "messages",
        run: () => client.from("messages").delete().eq("conversation_id", conversationId),
      },
      {
        name: "conversations",
        run: () => client.from("conversations").delete().eq("customer_id", customerId),
      },
      { name: "customer", run: () => client.from("customers").delete().eq("id", customerId) },
    ]);
  },
});
