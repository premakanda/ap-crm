import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import type { Actor, Lead, Priority } from "../domain/models.ts";

export interface LeadEndpoint {
  authenticate(token: string): Promise<Actor>;
  createLead(
    actor: Actor,
    input: { customerId: string; description: string; priority?: Priority },
  ): Promise<Lead>;
  log(event: { requestId: string; code: string; status: number }): void;
}

const statusCodes = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INTERNAL: 500,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
};

export function createLeadHandler(dependencies: LeadEndpoint) {
  return async (request: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const headers = { "Content-Type": "application/json", "X-Request-Id": requestId };
    try {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", requestId } }), {
          status: 405,
          headers: { ...headers, Allow: "POST" },
        });
      }
      const authorization = request.headers.get("Authorization");
      const match = authorization?.match(/^Bearer ([^\s]+)$/i);
      if (!match) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await dependencies.authenticate(match[1]);
      if (!["ADMIN", "MANAGER"].includes(actor.role)) {
        throw new BackendError("FORBIDDEN", "Staff access is required");
      }
      if (
        request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
          "application/json"
      ) {
        throw new BackendError("VALIDATION", "JSON body is required");
      }
      // Bound memory use even when Content-Length is absent or incorrect.
      const reader = request.body?.getReader();
      if (!reader) throw new BackendError("VALIDATION", "JSON body is required");
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > 16384) {
            await reader.cancel();
            throw new BackendError("VALIDATION", "Request body is too large");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const buffer = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.byteLength;
      }
      let input: unknown;
      try {
        input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
      } catch {
        throw new BackendError("VALIDATION", "Invalid JSON body");
      }
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new BackendError("VALIDATION", "Invalid request object");
      }
      const body = input as Record<string, unknown>;
      if (
        Object.keys(body).some((key) => !["customerId", "description", "priority"].includes(key))
      ) {
        throw new BackendError("VALIDATION", "Unknown request field");
      }
      const priority = body.priority;
      if (
        priority !== undefined &&
        (typeof priority !== "string" || !["NORMAL", "HIGH", "URGENT"].includes(priority))
      ) {
        throw new BackendError("VALIDATION", "Invalid priority");
      }
      const lead = await dependencies.createLead(actor, {
        customerId: requireUuid(body.customerId, "customerId"),
        description: requireText(body.description, "description", 4000),
        priority: priority as Priority | undefined,
      });
      return new Response(JSON.stringify({ data: lead, requestId }), { status: 201, headers });
    } catch (error) {
      const known = error instanceof BackendError
        ? error
        : new BackendError("INTERNAL", "Internal backend error");
      const status = statusCodes[known.code];
      dependencies.log({ requestId, code: known.code, status });
      return new Response(
        JSON.stringify({
          error: { code: known.code, message: known.message, requestId },
        }),
        { status, headers },
      );
    }
  };
}
