import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import type { WebsiteLeadStore } from "../application/ports.ts";
import type { Customer, Lead } from "../domain/models.ts";
import { BackendError } from "../domain/errors.ts";

export class SupabaseWebsiteStore implements WebsiteLeadStore {
  constructor(private readonly client: SupabaseClient, private readonly integrationKey: string) {}
  async submitOnce(requestId: string, customer: Customer, lead: Lead): Promise<string | void> {
    const { data, error } = await this.client.rpc("submit_website_lead", {
      p_integration_key: this.integrationKey,
      p_request_id: requestId,
      p_customer_id: customer.id,
      p_lead_id: lead.id,
      p_name: customer.name,
      p_phone: customer.phone,
      p_comment: lead.description,
      p_service: lead.serviceCategory ?? null,
    }).abortSignal(AbortSignal.timeout(10000));
    if (error?.code === "23505") throw new BackendError("CONFLICT", "Request identity conflict");
    if (error && ["22023", "23514", "22P02", "23502"].includes(error.code || "")) {
      throw new BackendError("VALIDATION", "Invalid website input");
    }
    if (error || data !== true) {
      throw new BackendError("UNAVAILABLE", "Website submission unavailable");
    }
    // Notification lookup is best effort after successful registration, including retries.
    try {
      const result = await this.client.from("webhook_events").select("crm_lead_id")
        .eq("channel", "WEBSITE").eq("integration_key", this.integrationKey)
        .eq("external_event_id", requestId).abortSignal(AbortSignal.timeout(3000)).maybeSingle();
      return result.error ? undefined : result.data?.crm_lead_id ?? undefined;
    } catch {
      return;
    }
  }
}
