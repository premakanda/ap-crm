import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import type { WebChat } from "../application/web-chat.ts";
import { jsonObject } from "./messaging-http.ts";
import { websiteInput } from "../application/website-input.ts";
import { leadDescription } from "../application/chat-description.ts";

export function webChatHandler(
  deps: {
    chat: WebChat;
    origins: string[];
    enabled: boolean;
    limit(subject: string, maximum: number): Promise<void>;
    log(event: { requestId: string; code: string; status: number }): void;
  },
) {
  return async (request: Request) => {
    const requestId = crypto.randomUUID();
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    });
    try {
      if (!deps.enabled) return new Response(null, { status: 404, headers });
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/functions\/v1\/api/, "/api");
      const routes = ["sessions", "messages", "history", "lead-draft", "lead-confirmation"];
      const action = path.replace(/^\/api\/v1\/chat\//, "");
      if (!routes.includes(action)) return new Response(null, { status: 404, headers });
      const origin = request.headers.get("Origin") || "";
      if (!deps.origins.includes(origin)) {
        throw new BackendError("FORBIDDEN", "Origin is not allowed");
      }
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Headers", "content-type, idempotency-key, authorization");
      headers.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
      if (request.method === "OPTIONS") {
        const allowed = request.headers.get("Access-Control-Request-Method");
        const names = (request.headers.get("Access-Control-Request-Headers") || "").toLowerCase()
          .split(",").map((v) => v.trim()).filter(Boolean);
        if (
          !allowed || !["POST", "GET"].includes(allowed) ||
          names.some((v) => !["authorization", "content-type", "idempotency-key"].includes(v))
        ) {
          throw new BackendError("FORBIDDEN", "Preflight not allowed");
        }
        return new Response(null, { status: 204, headers });
      }
      if (url.search) throw new BackendError("VALIDATION", "Query parameters not allowed");
      if (request.method !== (action === "history" ? "GET" : "POST")) {
        return new Response(null, { status: 405, headers });
      }
      if (action === "sessions") {
        const body = await jsonObject(request, 8192);
        if (Object.keys(body).length) throw new BackendError("VALIDATION", "Unknown request field");
        await deps.limit("web-chat-open", 30);
        return Response.json({ data: await deps.chat.open(), requestId }, { status: 201, headers });
      }
      const auth = request.headers.get("Authorization");
      const { session, hash } = await deps.chat.authenticate(
        auth?.startsWith("Bearer ") ? auth.slice(7) : null,
      );
      let input: Record<string, unknown> = {};
      let key = "";
      if (action !== "history") {
        key = requireUuid(request.headers.get("Idempotency-Key"), "Idempotency-Key");
        const body = await jsonObject(request, 8192);
        const allowed = action === "messages"
          ? ["content"]
          : action === "lead-draft"
          ? []
          : ["draftId", "confirmed", "name", "phone", "description"];
        if (Object.keys(body).some((k) => !allowed.includes(k))) {
          throw new BackendError("VALIDATION", "Unknown request field");
        }
        if (action === "messages") input = { content: requireText(body.content, "content", 1600) };
        if (action === "lead-confirmation") {
          if (body.confirmed !== true) {
            throw new BackendError("VALIDATION", "Explicit confirmation is required");
          }
          const contact = websiteInput({
            name: body.name,
            phone: body.phone,
            comment: "Подтверждение заявки",
          });
          input = {
            draftId: requireUuid(body.draftId, "draftId"),
            confirmed: true,
            name: contact.name,
            phone: contact.phone,
            ...(Object.hasOwn(body, "description")
              ? { description: leadDescription(body.description) }
              : {}),
          };
        }
      }
      // Invalid credentials and malformed requests cannot spend a valid visitor's quota.
      await deps.limit("web-chat:" + session.id, 30);
      const data = action === "history"
        ? { messages: await deps.chat.history(session) }
        : await deps.chat.execute(
          session,
          hash,
          key,
          action === "messages" ? "MESSAGE" : action === "lead-draft" ? "DRAFT" : "CONFIRM",
          input,
        );
      return Response.json({ data, requestId }, { status: 200, headers });
    } catch (error) {
      const known = error instanceof BackendError
        ? error
        : new BackendError("UNAVAILABLE", "Consultation unavailable");
      const status = {
        VALIDATION: 400,
        UNAUTHORIZED: 401,
        FORBIDDEN: 403,
        NOT_FOUND: 404,
        CONFLICT: 409,
        RATE_LIMITED: 429,
        UNAVAILABLE: 503,
        INTERNAL: 500,
      }[known.code];
      deps.log({ requestId, code: known.code, status });
      if (status === 429 || status === 503) headers.set("Retry-After", "60");
      return Response.json({
        error: {
          code: known.code,
          message: status >= 500 || status === 429
            ? "Сейчас не удаётся получить ответ. Повторите позже или оставьте заявку."
            : known.message,
          requestId,
        },
      }, { status, headers });
    }
  };
}
