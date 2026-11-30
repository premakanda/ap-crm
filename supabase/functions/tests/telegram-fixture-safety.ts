import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import type { CleanupStep } from "./fixture-cleanup.ts";

export const syntheticIntegrationKey = "synthetic-sprint04";
export const syntheticWebhookSecret = ["synthetic", "sprint04", "webhook"].join("-");
export function requireSyntheticTelegram(settings: {
  integrationKey?: string;
  secret?: string;
  verified?: string;
}) {
  if (
    settings.integrationKey !== syntheticIntegrationKey ||
    settings.secret !== syntheticWebhookSecret || settings.verified !== "1"
  ) {
    throw new Error(
      "Use the verified synthetic Telegram connection via npm run backend:test:integration",
    );
  }
}

// A fixed namespace is allowed only after an empty preflight and exclusive lease.
// Empty preflight + lease establish ownership of the planned external identities.
// Cleanup discovers only these identities, then deletes exact recorded primary keys.
export class SyntheticTelegramFixtures {
  private readonly leaseId = crypto.randomUUID();
  private leaseOwned = false;
  private ready = false;
  private readonly records = new Map<string, Set<string>>();
  constructor(
    private readonly client: SupabaseClient,
    private readonly chatIds: string[],
    private readonly eventIds: string[],
    private readonly replyIds: string[],
  ) {}
  record(table: string, id: string) {
    if (!this.ready) throw new Error("Fixture ownership is not established");
    if (!this.records.has(table)) this.records.set(table, new Set());
    this.records.get(table)!.add(id);
  }
  private ids(table: string) {
    return [...(this.records.get(table) ?? [])];
  }
  private async assertEmpty() {
    for (const table of ["customer_channels", "conversations", "webhook_events"]) {
      const query = this.client.from(table).select("id").eq("channel", "TELEGRAM")
        .eq("integration_key", syntheticIntegrationKey);
      const result = await (table === "webhook_events" && this.leaseOwned
        ? query.neq("id", this.leaseId)
        : query).limit(1);
      if (result.error) {
        throw new Error("Synthetic fixture preflight failed; details withheld");
      }
      if (result.data!.length) {
        throw new Error(
          "Synthetic fixtures already exist; nothing will be changed or removed",
        );
      }
    }
  }
  async acquire() {
    await this.assertEmpty();
    const lease = await this.client.from("webhook_events").insert({
      id: this.leaseId,
      channel: "TELEGRAM",
      integration_key: syntheticIntegrationKey,
      external_event_id: "synthetic-test-lease",
    }).select("id").single();
    if (lease.error || lease.data?.id !== this.leaseId) {
      throw new Error("Synthetic test connection is busy; lease not acquired");
    }
    this.leaseOwned = true;
    await this.assertEmpty();
    this.ready = true;
  }
  async assertUnusedIds(customerId: string, userIds: string[]) {
    for (
      const [table, ids] of [
        ["customers", [customerId]],
        ["profiles", userIds],
        ["messages", this.replyIds],
      ] as const
    ) {
      const result = await this.client.from(table).select("id").in("id", [...ids]).limit(1);
      if (result.error || result.data!.length) {
        throw new Error("Planned fixture ID is not available; no fixture writes permitted");
      }
    }
    for (const id of userIds) {
      const result = await this.client.auth.admin.getUserById(id);
      if (result.error?.status !== 404) {
        throw new Error("Planned Auth fixture ID is not available; details withheld");
      }
    }
  }
  private async discover() {
    if (!this.ready) return { error: null };
    const lease = await this.client.from("webhook_events").select("id").eq("id", this.leaseId).eq(
      "external_event_id",
      "synthetic-test-lease",
    ).single();
    if (lease.error || !lease.data) return { error: "Owned synthetic lease is missing" };
    const channels = await this.client.from("customer_channels").select("id,customer_id").eq(
      "channel",
      "TELEGRAM",
    ).eq("integration_key", syntheticIntegrationKey).in("external_user_id", this.chatIds);
    if (channels.error) return { error: "Cannot discover owned channels" };
    for (const row of channels.data!) {
      this.record("customer_channels", row.id);
      this.record("customers", row.customer_id);
    }
    const conversations = await this.client.from("conversations").select("id,customer_id").eq(
      "channel",
      "TELEGRAM",
    ).eq("integration_key", syntheticIntegrationKey).in("external_chat_id", this.chatIds);
    if (conversations.error) return { error: "Cannot discover owned conversations" };
    for (const row of conversations.data!) {
      // Do not adopt a conversation belonging to a customer outside our owned graph.
      if (!this.ids("customers").includes(row.customer_id)) {
        return { error: "Unexpected conversation owner" };
      }
      this.record("conversations", row.id);
    }
    const inbound = await this.client.from("messages").select("id").in(
      "conversation_id",
      this.ids("conversations"),
    ).eq("direction", "INBOUND").in("external_message_id", ["1", "2"]);
    if (inbound.error) return { error: "Cannot discover owned inbound messages" };
    const outbound = await this.client.from("messages").select("id").in(
      "conversation_id",
      this.ids("conversations"),
    ).eq("direction", "OUTBOUND").in("id", this.replyIds);
    if (outbound.error) return { error: "Cannot discover owned outbound messages" };
    for (const row of [...inbound.data!, ...outbound.data!]) this.record("messages", row.id);
    const events = await this.client.from("webhook_events").select("id").eq("channel", "TELEGRAM")
      .eq("integration_key", syntheticIntegrationKey).in("external_event_id", this.eventIds);
    if (events.error) return { error: "Cannot discover owned events" };
    for (const row of events.data!) this.record("webhook_events", row.id);
    return { error: null };
  }
  cleanup(): CleanupStep[] {
    return [
      { name: "discover exact owned synthetic IDs", run: () => this.discover() },
      ...[
        "messages",
        "conversations",
        "customer_channels",
        "customers",
        "webhook_events",
        "profiles",
      ].map((table) => ({
        name: "owned " + table,
        run: async () => {
          const ids = this.ids(table);
          return ids.length
            ? await this.client.from(table).delete().in("id", ids)
            : { error: null };
        },
      })),
      {
        name: "owned Auth users",
        run: async () => {
          let failed = false;
          for (const id of this.ids("auth.users")) {
            try {
              const result = await this.client.auth.admin.deleteUser(id);
              if (result.error && result.error.status !== 404) failed = true;
            } catch {
              failed = true;
            }
          }
          return { error: failed ? "Auth deletion failed" : null };
        },
      },
      {
        name: "owned synthetic lease",
        run: async () =>
          this.leaseOwned
            ? await this.client.from("webhook_events").delete().eq("id", this.leaseId).eq(
              "external_event_id",
              "synthetic-test-lease",
            )
            : { error: null },
      },
    ];
  }
}
