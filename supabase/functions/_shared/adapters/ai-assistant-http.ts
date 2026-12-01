import { BackendError, requireUuid } from "../domain/errors.ts";
import type { Actor } from "../domain/models.ts";
import type { AISuggestion } from "../application/ai-assistant.ts";
import { jsonObject } from "./messaging-http.ts";
export function aiAssistantHandler(dependencies: {
  authenticate(token: string): Promise<Actor>;
  suggest(actor: Actor, conversationId: string): Promise<AISuggestion>;
  log(event: { requestId: string; code: string; status: number }): void;
}) {
  return async (request: Request) => {
    const requestId = crypto.randomUUID();
    try {
      if (request.method !== "POST") {
        return new Response(null, { status: 405, headers: { Allow: "POST" } });
      }
      const token = request.headers.get("Authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
      if (!token) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await dependencies.authenticate(token);
      if (!["ADMIN", "MANAGER"].includes(actor.role)) {
        throw new BackendError("FORBIDDEN", "Staff access is required");
      }
      const input = await jsonObject(request, 2048);
      if (Object.keys(input).some((key) => key !== "conversationId")) {
        throw new BackendError("VALIDATION", "Unknown request field");
      }
      return Response.json({
        data: await dependencies.suggest(
          actor,
          requireUuid(input.conversationId, "conversationId"),
        ),
        requestId,
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const known = error instanceof BackendError
        ? error
        : new BackendError("INTERNAL", "AI suggestion is unavailable");
      const status = {
        UNAUTHORIZED: 401,
        FORBIDDEN: 403,
        VALIDATION: 400,
        NOT_FOUND: 404,
        CONFLICT: 409,
        INTERNAL: 500,
        RATE_LIMITED: 429,
        UNAVAILABLE: 503,
      }[known.code];
      dependencies.log({ requestId, code: known.code, status });
      return Response.json({ error: { code: known.code, message: known.message, requestId } }, {
        status,
        headers: { "Cache-Control": "no-store" },
      });
    }
  };
}
