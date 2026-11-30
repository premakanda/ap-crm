import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import type { Actor } from "../domain/models.ts";

export interface IncomingText {
  eventId: string;
  userId: string;
  chatId: string;
  messageId: string;
  content: string;
}
export type SendResult =
  | { outcome: "SENT"; externalMessageId: string }
  | { outcome: "FAILED" }
  | { outcome: "UNKNOWN" };
export interface MessagingProvider {
  sendText(chatId: string, content: string): Promise<SendResult>;
}
export interface Reply {
  created: boolean;
  messageId: string;
  chatId: string;
  deliveryStatus: "PENDING" | "SENT" | "FAILED";
  externalMessageId: string | null;
}
export interface MessagingStore {
  receive(integrationKey: string, input: IncomingText): Promise<{ duplicate: boolean }>;
  reserve(integrationKey: string, actor: Actor, input: ReplyInput): Promise<Reply>;
  finish(id: string, result: Exclude<SendResult, { outcome: "UNKNOWN" }>): Promise<void>;
}
export interface ReplyInput {
  requestId: string;
  conversationId: string;
  content: string;
}

export class Messaging {
  constructor(
    private readonly store: MessagingStore,
    private readonly provider: MessagingProvider,
    private readonly integrationKey: string,
  ) {
    requireText(integrationKey, "integrationKey", 128);
  }
  receive(input: IncomingText) {
    return this.store.receive(this.integrationKey, input);
  }
  async send(actor: Actor, input: ReplyInput) {
    if (!actor || !["ADMIN", "MANAGER"].includes(actor.role)) {
      throw new BackendError("FORBIDDEN", "Staff access is required");
    }
    requireUuid(input.requestId, "requestId");
    requireUuid(input.conversationId, "conversationId");
    requireText(input.content, "content", 4096);
    const reply = await this.store.reserve(this.integrationKey, actor, input);
    if (reply.created) {
      // A crash or uncertain response leaves PENDING. Never dispatch a reserved ID twice.
      let result: SendResult;
      try {
        result = await this.provider.sendText(reply.chatId, input.content);
      } catch {
        result = { outcome: "UNKNOWN" };
      }
      if (result.outcome !== "UNKNOWN") {
        await this.store.finish(reply.messageId, result);
        reply.deliveryStatus = result.outcome;
        reply.externalMessageId = result.outcome === "SENT" ? result.externalMessageId : null;
      }
    }
    return {
      messageId: reply.messageId,
      deliveryStatus: reply.deliveryStatus,
      externalMessageId: reply.externalMessageId,
    };
  }
}
