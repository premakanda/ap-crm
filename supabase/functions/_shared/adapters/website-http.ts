import { BackendError, requireUuid } from "../domain/errors.ts";
import { websiteInput, type WebsiteLeadInput } from "../application/website-input.ts";
import { jsonObject } from "./messaging-http.ts";

export function websiteLeadHandler(dependencies: {
  enabled: boolean;
  origins: string[];
  limit(): Promise<void>;
  submit(requestId: string, input: WebsiteLeadInput): Promise<void>;
  log(event: { requestId: string; code: string; status: number }): void;
}) {
  const origins = new Set(dependencies.origins);
  return async (request: Request): Promise<Response> => {
    const headers = new Headers({
      "Cache-Control": "no-store",
      Vary: "Origin",
      "X-Content-Type-Options": "nosniff",
    });
    if (!dependencies.enabled) return new Response(null, { status: 404, headers });
    const url = new URL(request.url);
    if (!["/api/v1/leads", "/functions/v1/api/v1/leads"].includes(url.pathname)) {
      return new Response(null, { status: 404, headers });
    }
    const requestId = crypto.randomUUID();
    try {
      const origin = request.headers.get("Origin");
      if (!origin || !origins.has(origin)) {
        throw new BackendError("FORBIDDEN", "Origin is not allowed");
      }
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Headers", "content-type, idempotency-key");
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      if (request.method === "OPTIONS") {
        const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
          .toLowerCase().split(",").map((header) => header.trim()).filter(Boolean);
        if (
          request.headers.get("Access-Control-Request-Method") !== "POST" ||
          requestedHeaders.some((header) => !["content-type", "idempotency-key"].includes(header))
        ) throw new BackendError("FORBIDDEN", "Preflight is not allowed");
        return new Response(null, { status: 204, headers });
      }
      if (request.method !== "POST") {
        headers.set("Allow", "POST, OPTIONS");
        return new Response(null, { status: 405, headers });
      }
      if (url.search) throw new BackendError("VALIDATION", "Query parameters are not accepted");
      const key = requireUuid(request.headers.get("Idempotency-Key"), "Idempotency-Key");
      const input = websiteInput(await jsonObject(request, 8192));
      // This is an isolated public WEBSITE quota, never the staff/webhook work quota.
      await dependencies.limit();
      await dependencies.submit(key, input);
      return Response.json({ data: { accepted: true }, requestId }, { status: 202, headers });
    } catch (error) {
      const known = error instanceof BackendError
        ? error
        : new BackendError("INTERNAL", "Submission unavailable");
      const status = {
        VALIDATION: 400,
        FORBIDDEN: 403,
        UNAUTHORIZED: 401,
        NOT_FOUND: 404,
        CONFLICT: 409,
        RATE_LIMITED: 429,
        UNAVAILABLE: 503,
        INTERNAL: 500,
      }[known.code];
      dependencies.log({ requestId, code: known.code, status });
      if (status === 429 || status === 503) headers.set("Retry-After", "60");
      // Never expose customer/lead IDs, payloads or database diagnostics.
      return Response.json({
        error: {
          code: known.code,
          message: status >= 500 ? "Submission unavailable" : known.message,
          requestId,
        },
      }, { status, headers });
    }
  };
}
