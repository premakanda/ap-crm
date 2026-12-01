import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import type { Actor } from "../domain/models.ts";

export interface IncomingText {
  eventId: string;
  userId: string;
  chatId: string;
  messageId: string;
  content: string;
}
export type IncomingService = Omit<IncomingText, "content"> & { kind: "START" | "UNSUPPORTED" };
export const telegramWelcome =
  "Здравствуйте! Это бот АкваПрема для обращений по отоплению, водоснабжению, канализации и сантехнике. Опишите вашу задачу текстом — сотрудник ответит здесь. Сейчас поддерживаются только текстовые сообщения; голосовые, фотографии и видео не обрабатываются.";
export const telegramTextOnly =
  "Спасибо за сообщение! Сейчас бот принимает только текст. Пожалуйста, напишите ваш вопрос текстовым сообщением — сотрудник сможет прочитать его и ответить. Голосовые, фотографии, видео и другие вложения не обрабатываются.";
export interface ServiceReservation {
  reservationId: string;
  created: boolean;
  deliveryStatus: "PENDING" | "SENT" | "FAILED";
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
  reserveService?(integrationKey: string, input: IncomingService): Promise<ServiceReservation>;
  finishService?(id: string, result: Exclude<SendResult, { outcome: "UNKNOWN" }>): Promise<void>;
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
  async service(input: IncomingService) {
    if (!this.store.reserveService || !this.store.finishService) {
      throw new BackendError("UNAVAILABLE", "Service reply storage unavailable");
    }
    const reservation = await this.store.reserveService(this.integrationKey, input);
    if (reservation.created) {
      let result: SendResult;
      try {
        result = await this.provider.sendText(
          input.chatId,
          input.kind === "START" ? telegramWelcome : telegramTextOnly,
        );
      } catch {
        result = { outcome: "UNKNOWN" };
      }
      if (result.outcome !== "UNKNOWN") {
        await this.store.finishService(reservation.reservationId, result);
      }
    }
    return { duplicate: !reservation.created };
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
