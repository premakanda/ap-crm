import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import type { Actor } from "../domain/models.ts";
import type { IncomingService, IncomingText, ReplyInput } from "../application/messaging.ts";

type Log = (event: { requestId: string; code: string; status: number }) => void;
const statuses = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INTERNAL: 500,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
};
function endpoint(action: (request: Request) => Promise<unknown>, log: Log) {
  return async (request: Request) => {
    const requestId = crypto.randomUUID();
    const headers = { "Content-Type": "application/json", "X-Request-Id": requestId };
    try {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", requestId } }), {
          status: 405,
          headers: { ...headers, Allow: "POST" },
        });
      }
      return new Response(JSON.stringify({ data: await action(request), requestId }), {
        status: 200,
        headers,
      });
    } catch (error) {
      const known = error instanceof BackendError
        ? error
        : new BackendError("INTERNAL", "Internal backend error");
      const status = statuses[known.code];
      log({ requestId, code: known.code, status });
      return new Response(
        JSON.stringify({ error: { code: known.code, message: known.message, requestId } }),
        { status, headers },
      );
    }
  };
}
export async function jsonObject(
  request: Request,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  ) throw new BackendError("VALIDATION", "JSON body is required");
  const reader = request.body?.getReader();
  if (!reader) throw new BackendError("VALIDATION", "JSON body is required");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new BackendError("VALIDATION", "Request body is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new BackendError("VALIDATION", "Invalid JSON object");
  }
}
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
function integer(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min;
}
export function parseTelegramInput(
  update: Record<string, unknown>,
): IncomingText | IncomingService | null {
  if (!integer(update.update_id, 0)) throw new BackendError("VALIDATION", "Invalid update ID");
  if (update.message === undefined) return null;
  const message = object(update.message);
  if (!message) throw new BackendError("VALIDATION", "Invalid message");
  const chat = object(message.chat);
  if (chat?.type !== "private") return null;
  const from = object(message.from);
  if (from?.is_bot === true) return null;
  if (
    !integer(message.message_id, 1) || !integer(chat.id, 1) || !integer(from?.id, 1) ||
    from?.is_bot !== false || chat.id !== from.id
  ) throw new BackendError("VALIDATION", "Invalid private message identity");
  const identity = {
    eventId: String(update.update_id),
    userId: String(from.id),
    chatId: String(chat.id),
    messageId: String(message.message_id),
  };
  if (message.text === undefined) return { ...identity, kind: "UNSUPPORTED" };
  requireText(message.text, "text", 4096);
  if (/^\/start(?:@aquaprema_bot)?(?:\s+.*)?$/iu.test((message.text as string).trim())) {
    return { ...identity, kind: "START" };
  }
  return { ...identity, content: message.text as string };
}
export function parseTelegramText(update: Record<string, unknown>): IncomingText | null {
  const input = parseTelegramInput(update);
  return input && "content" in input ? input : null;
}
export function telegramWebhookHandler(dependencies: {
  notificationsOnly?: boolean;
  secret: string;
  afterAuthentication?(): Promise<void>;
  receive(input: IncomingText): Promise<{ duplicate: boolean }>;
  service?(input: IncomingService): Promise<{ duplicate: boolean }>;
  log: Log;
}) {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(dependencies.secret)) {
    throw new Error("Webhook configuration is incomplete");
  }
  return endpoint(async (request) => {
    const supplied = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(supplied)) {
      throw new BackendError("UNAUTHORIZED", "Invalid webhook credentials");
    }
    const digest = async (value: string) =>
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
    const [actual, expected] = await Promise.all([digest(supplied), digest(dependencies.secret)]);
    let difference = 0;
    for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
    if (difference) throw new BackendError("UNAUTHORIZED", "Invalid webhook credentials");
    await dependencies.afterAuthentication?.();
    const body = await jsonObject(request, 65536);
    if (dependencies.notificationsOnly) return { accepted: true, ignored: true };
    const input = parseTelegramInput(body);
    if (!input) return { accepted: true, ignored: true };
    if ("kind" in input && !dependencies.service) {
      throw new BackendError("UNAVAILABLE", "Service reply unavailable");
    }
    const result = "kind" in input
      ? await dependencies.service!(input)
      : await dependencies.receive(input);
    return { accepted: true, duplicate: result.duplicate };
  }, dependencies.log);
}
export function sendMessageHandler(dependencies: {
  authenticate(token: string): Promise<Actor>;
  send(actor: Actor, input: ReplyInput): Promise<unknown>;
  log: Log;
}) {
  return endpoint(async (request) => {
    const token = request.headers.get("Authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) throw new BackendError("UNAUTHORIZED", "Authentication is required");
    const actor = await dependencies.authenticate(token);
    if (!["ADMIN", "MANAGER"].includes(actor.role)) {
      throw new BackendError("FORBIDDEN", "Staff access is required");
    }
    const input = await jsonObject(request, 32768);
    if (
      Object.keys(input).some((key) => !["requestId", "conversationId", "content"].includes(key))
    ) throw new BackendError("VALIDATION", "Unknown request field");
    const requestId = requireUuid(input.requestId, "requestId");
    const conversationId = requireUuid(input.conversationId, "conversationId");
    requireText(input.content, "content", 4096);
    return dependencies.send(actor, {
      requestId,
      conversationId,
      content: input.content as string,
    });
  }, dependencies.log);
}
