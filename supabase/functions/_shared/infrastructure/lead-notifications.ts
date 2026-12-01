import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import type { LeadNotifier } from "../application/ports.ts";
import type { MessagingProvider } from "../application/messaging.ts";
import { safeErrorLog } from "../adapters/production-security.ts";
import { TelegramAdapter } from "./telegram-adapter.ts";
import { requireUuid } from "../domain/errors.ts";

export class LeadNotifications implements LeadNotifier {
  constructor(
    private readonly client: SupabaseClient,
    private readonly provider: MessagingProvider,
    private readonly recipient: string,
    private readonly log = () =>
      safeErrorLog({ requestId: crypto.randomUUID(), code: "UNAVAILABLE", status: 503 }),
  ) {
    if (!/^[1-9][0-9]{0,15}$/.test(recipient)) throw new Error("Notification recipient is invalid");
  }
  async created(leadId: string): Promise<void> {
    try {
      const id = requireUuid(leadId, "leadId");
      const lead = await this.client.from("leads").select("customer_id,description")
        .eq("id", id).abortSignal(AbortSignal.timeout(3000)).maybeSingle();
      if (lead.error || !lead.data) throw new Error("Notification lead unavailable");
      const customer = await this.client.from("customers").select("name,phone")
        .eq("id", lead.data.customer_id).abortSignal(AbortSignal.timeout(3000)).maybeSingle();
      if (customer.error || !customer.data) throw new Error("Notification customer unavailable");
      const heading = `Имя: ${customer.data.name || "Не указано"}\nТелефон: ${
        customer.data.phone || "Не указан"
      }\nКомментарий: `;
      const comment = String(lead.data.description);
      const available = 4096 - heading.length;
      const text = heading +
        (comment.length <= available ? comment : comment.slice(0, available - 1) + "…");
      // The ledger row exists only after the lead transaction has committed.
      const { data, error } = await this.client.rpc("claim_lead_notification", { p_lead: leadId })
        .abortSignal(AbortSignal.timeout(3000));
      if (error || typeof data !== "boolean") throw new Error("Notification claim unavailable");
      if (!data) return;
      const result = await this.provider.sendText(
        this.recipient,
        text,
      );
      // UNKNOWN remains PENDING. No automatic retry after an uncertain send.
      if (result.outcome !== "UNKNOWN") {
        const update = await this.client.from("webhook_events").update({
          service_reply_status: result.outcome,
          service_external_message_id: result.outcome === "SENT" ? result.externalMessageId : null,
        }).eq("channel", "LEAD_NOTIFICATION").eq("integration_key", "crm-leads").eq(
          "crm_lead_id",
          leadId,
        ).abortSignal(AbortSignal.timeout(3000));
        if (update.error) throw new Error("Notification status unavailable");
      }
      if (result.outcome !== "SENT") this.log();
    } catch {
      this.log();
    }
  }
}
export function notificationRuntime(
  client: SupabaseClient,
  get = (name: string) => Deno.env.get(name),
): LeadNotifier {
  const enabled = get("TELEGRAM_NOTIFICATIONS_ENABLED") || "false";
  if (enabled === "false") return { created: async () => {} };
  const unavailable = {
    created: () => {
      safeErrorLog({ requestId: crypto.randomUUID(), code: "UNAVAILABLE", status: 503 });
      return Promise.resolve();
    },
  };
  // Bad notification settings must fail closed for sending, not for lead registration.
  if (enabled !== "true") return unavailable;
  try {
    return new LeadNotifications(
      client,
      new TelegramAdapter(get("TELEGRAM_BOT_TOKEN") || ""),
      get("TELEGRAM_NOTIFICATION_CHAT_ID") || "",
    );
  } catch {
    return unavailable;
  }
}
