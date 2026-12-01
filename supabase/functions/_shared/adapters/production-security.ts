import { BackendError } from "../domain/errors.ts";
import type { Actor } from "../domain/models.ts";

export function safeErrorLog(
  event: { requestId: string; code: string; status: number },
  write = (line: string) => console.warn(line),
) {
  const codes = [
    "VALIDATION",
    "NOT_FOUND",
    "CONFLICT",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "INTERNAL",
    "RATE_LIMITED",
    "UNAVAILABLE",
  ];
  write(JSON.stringify({
    requestId: /^[0-9a-f-]{36}$/i.test(event.requestId) ? event.requestId : crypto.randomUUID(),
    code: codes.includes(event.code) ? event.code : "INTERNAL",
    status: Number.isInteger(event.status) && event.status >= 400 && event.status <= 599
      ? event.status
      : 500,
  }));
}
export async function requestLimit(
  consume: (keyHash: string, limit: number) => Promise<boolean>,
  subject: string,
  limit: number,
) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subject)),
  );
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (!await consume(key, limit)) throw new BackendError("RATE_LIMITED", "Request limit exceeded");
}
export function protectEndpoint(
  handler: (request: Request) => Promise<Response>,
  log = safeErrorLog,
) {
  return async (request: Request): Promise<Response> => {
    let response: Response;
    try {
      response = await handler(request);
    } catch (error) {
      const requestId = crypto.randomUUID();
      const limited = error instanceof BackendError && error.code === "RATE_LIMITED";
      const unavailable = error instanceof BackendError && error.code === "UNAVAILABLE";
      const status = limited ? 429 : unavailable ? 503 : 500;
      const code = limited ? "RATE_LIMITED" : unavailable ? "UNAVAILABLE" : "INTERNAL";
      log({ requestId, code, status });
      response = Response.json({
        error: {
          code,
          message: limited ? "Request limit exceeded" : "Service unavailable",
          requestId,
        },
      }, { status });
    }
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    if (response.status === 429 || response.status === 503) {
      response.headers.set("Retry-After", "60");
    }
    return response;
  };
}

// Call only after credentials have been verified by the HTTP/Auth adapter.
export function authenticatedQuotas(
  endpoint: string,
  consume: (keyHash: string, limit: number) => Promise<boolean>,
) {
  const global = () =>
    requestLimit(
      consume,
      `global:${endpoint}`,
      endpoint === "telegram-webhook" ? 240 : 120,
    );
  return {
    actor: async (actor: Actor) => {
      if (!["ADMIN", "MANAGER"].includes(actor.role)) {
        throw new BackendError("FORBIDDEN", "Staff access is required");
      }
      await global();
      await requestLimit(
        consume,
        `staff:${endpoint}:${actor.id}`,
        endpoint === "ai-assistant" ? 10 : 30,
      );
      return actor;
    },
    webhook: global,
    sender: (integration: string, userId: string) =>
      requestLimit(consume, `telegram:${integration}:${userId}`, 30),
  };
}
