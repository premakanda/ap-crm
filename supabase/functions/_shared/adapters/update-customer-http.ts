import { BackendError, requireUuid } from "../domain/errors.ts";
import type { Actor, Customer } from "../domain/models.ts";
import { jsonObject } from "./messaging-http.ts";

export function updateCustomerHandler(dependencies: {
  authenticate(token: string): Promise<Actor>;
  update(actor: Actor, id: string, input: { name: unknown; phone: unknown }): Promise<Customer>;
  remove(actor: Actor, id: string): Promise<Customer>;
  log(event: { requestId: string; code: string; status: number }): void;
}) {
  return async (request: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    try {
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
      const token = request.headers.get("Authorization")?.match(/^Bearer ([^\s]+)$/iu)?.[1];
      if (!token) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await dependencies.authenticate(token);
      if (!["ADMIN", "MANAGER"].includes(actor.role)) throw new BackendError("FORBIDDEN", "Staff access is required");
      const body = await jsonObject(request, 2048);
      if (body.action === "delete" && Object.keys(body).every(key => key === "action" || key === "customerId")) {
        const customer = await dependencies.remove(actor, requireUuid(body.customerId, "customerId"));
        return Response.json({ data: { id: customer.id }, requestId });
      }
      if (Object.keys(body).some(key => !["customerId", "name", "phone"].includes(key))) {
        throw new BackendError("VALIDATION", "Unknown request field");
      }
      const data = await dependencies.update(actor, requireUuid(body.customerId, "customerId"), {
        name: body.name, phone: body.phone,
      });
      return Response.json({ data, requestId });
    } catch (error) {
      const known = error instanceof BackendError ? error : new BackendError("INTERNAL", "Internal backend error");
      const status = { VALIDATION: 400, NOT_FOUND: 404, CONFLICT: 409, UNAUTHORIZED: 401,
        FORBIDDEN: 403, INTERNAL: 500, RATE_LIMITED: 429, UNAVAILABLE: 503 }[known.code];
      dependencies.log({ requestId, code: known.code, status });
      return Response.json({ error: { code: known.code, message: known.message, requestId } }, { status });
    }
  };
}
