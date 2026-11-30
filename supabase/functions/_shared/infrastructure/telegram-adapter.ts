import type { MessagingProvider, SendResult } from "../application/messaging.ts";

export class TelegramAdapter implements MessagingProvider {
  constructor(private readonly token: string, private readonly transport: typeof fetch = fetch) {
    if (!token) throw new Error("Telegram configuration is incomplete");
  }
  async sendText(chatId: string, content: string): Promise<SendResult> {
    try {
      const response = await this.transport(
        `https://api.telegram.org/bot${this.token}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: content }),
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        },
      );
      const body = await response.json();
      if (
        response.ok && body?.ok === true && Number.isSafeInteger(body.result?.message_id) &&
        body.result.message_id > 0 && body.result.chat?.type === "private" &&
        String(body.result.chat.id) === chatId
      ) {
        return { outcome: "SENT", externalMessageId: String(body.result.message_id) };
      }
      // Only an explicit Telegram 4xx error is a confirmed rejection. No retries here.
      if (
        response.status >= 400 && response.status < 500 && body?.ok === false &&
        body.error_code === response.status
      ) return { outcome: "FAILED" };
      return { outcome: "UNKNOWN" };
    } catch {
      // URLs contain the bot token: never propagate raw fetch exceptions.
      return { outcome: "UNKNOWN" };
    }
  }
}
