import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { BackendError } from "../domain/errors.ts";
import type { Actor } from "../domain/models.ts";
import type {
  IncomingService,
  IncomingText,
  MessagingStore,
  Reply,
  ReplyInput,
  SendResult,
  ServiceReservation,
} from "../application/messaging.ts";

function fail(error: { code?: string }): never {
  if (["23505"].includes(error.code ?? "")) {
    throw new BackendError("CONFLICT", "Message identity conflict");
  }
  if (["22023", "23514", "22P02"].includes(error.code ?? "")) {
    throw new BackendError("VALIDATION", "Invalid message");
  }
  if (error.code === "42501") throw new BackendError("FORBIDDEN", "Staff access is required");
  if (error.code === "P0002") throw new BackendError("NOT_FOUND", "Conversation not found");
  throw new BackendError("INTERNAL", "Messaging storage operation failed");
}
export class SupabaseMessagingStore implements MessagingStore {
  constructor(private readonly client: SupabaseClient) {}
  async reserveService(
    integrationKey: string,
    input: IncomingService,
  ): Promise<ServiceReservation> {
    const { data, error } = await this.client.rpc("reserve_telegram_service_reply", {
      p_integration_key: integrationKey,
      p_event_id: input.eventId,
      p_user_id: input.userId,
      p_chat_id: input.chatId,
      p_message_id: input.messageId,
      p_kind: input.kind,
    });
    if (error) fail(error);
    return data;
  }
  async finishService(
    id: string,
    result: Exclude<SendResult, { outcome: "UNKNOWN" }>,
  ): Promise<void> {
    const { data, error } = await this.client.from("webhook_events").update({
      service_reply_status: result.outcome,
      service_external_message_id: result.outcome === "SENT" ? result.externalMessageId : null,
      status: result.outcome === "SENT" ? "PROCESSED" : "FAILED",
    }).eq("id", id).eq("service_reply_status", "PENDING").select("id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new BackendError("CONFLICT", "Service reply state changed");
  }
  async receive(integrationKey: string, input: IncomingText): Promise<{ duplicate: boolean }> {
    const { data, error } = await this.client.rpc("receive_telegram_text", {
      p_integration_key: integrationKey,
      p_event_id: input.eventId,
      p_user_id: input.userId,
      p_chat_id: input.chatId,
      p_message_id: input.messageId,
      p_content: input.content,
    });
    if (error) fail(error);
    return data;
  }
  async reserve(integrationKey: string, actor: Actor, input: ReplyInput): Promise<Reply> {
    const { data, error } = await this.client.rpc("reserve_telegram_reply", {
      p_integration_key: integrationKey,
      p_request_id: input.requestId,
      p_actor_id: actor.id,
      p_conversation_id: input.conversationId,
      p_content: input.content,
    });
    if (error) fail(error);
    return data;
  }
  async finish(id: string, result: Exclude<SendResult, { outcome: "UNKNOWN" }>): Promise<void> {
    const { data, error } = await this.client.from("messages").update({
      delivery_status: result.outcome,
      external_message_id: result.outcome === "SENT" ? result.externalMessageId : null,
    }).eq("id", id).eq("delivery_status", "PENDING").select("id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new BackendError("CONFLICT", "Message state changed");
  }
}
