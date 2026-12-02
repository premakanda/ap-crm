import { BackendError, requireUuid } from "../domain/errors.ts";
import type { Actor, Lead, LeadStatus, Priority } from "../domain/models.ts";
import { jsonObject } from "./messaging-http.ts";
export function changeLeadStatusHandler(dependencies: {
  authenticate(token: string): Promise<Actor>;
  priority?(actor: Actor, id: string, priority: Priority): Promise<Lead>;
  remove?(actor: Actor, id: string): Promise<Lead>;
  change(
    actor: Actor,
    id: string,
    status: LeadStatus,
    dates: { scheduledAt?: string; completedAt?: string },
  ): Promise<Lead>;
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
      const body = await jsonObject(request, 8192);
      const id = requireUuid(body.leadId, "leadId");
      if (body.action !== undefined) {
        let data: Lead;
        if (body.action === "priority" && dependencies.priority &&
          Object.keys(body).every(key => ["leadId", "action", "priority"].includes(key)) &&
          typeof body.priority === "string" && ["NORMAL", "HIGH", "URGENT"].includes(body.priority)) {
          data = await dependencies.priority(actor, id, body.priority as Priority);
        } else if (body.action === "delete" && dependencies.remove &&
          Object.keys(body).every(key => ["leadId", "action"].includes(key))) {
          data = await dependencies.remove(actor, id);
        } else throw new BackendError("VALIDATION", "Invalid lead action");
        return Response.json({ data, requestId });
      }
      if (
        Object.keys(body).some((key) =>
          !["leadId", "status", "scheduledAt", "completedAt"].includes(key)
        )
      ) throw new BackendError("VALIDATION", "Unknown request field");
      const statuses = [
        "NEW",
        "QUALIFICATION",
        "NEGOTIATION",
        "SCHEDULED",
        "IN_PROGRESS",
        "COMPLETED",
        "CANCELLED",
      ];
      if (typeof body.status !== "string" || !statuses.includes(body.status)) {
        throw new BackendError("VALIDATION", "Invalid lead status");
      }
      for (const key of ["scheduledAt", "completedAt"]) {
        if (body[key] !== undefined && typeof body[key] !== "string") {
          throw new BackendError("VALIDATION", "Invalid date");
        }
      }
      const data = await dependencies.change(
        actor,
        requireUuid(body.leadId, "leadId"),
        body.status as LeadStatus,
        {
          ...(body.scheduledAt !== undefined ? { scheduledAt: body.scheduledAt as string } : {}),
          ...(body.completedAt !== undefined ? { completedAt: body.completedAt as string } : {}),
        },
      );
      return Response.json({ data, requestId });
    } catch (error) {
      const known = error instanceof BackendError
        ? error
        : new BackendError("INTERNAL", "Internal backend error");
      const status = {
        VALIDATION: 400,
        NOT_FOUND: 404,
        CONFLICT: 409,
        UNAUTHORIZED: 401,
        FORBIDDEN: 403,
        INTERNAL: 500,
        RATE_LIMITED: 429,
        UNAVAILABLE: 503,
      }[known.code];
      dependencies.log({ requestId, code: known.code, status });
      return Response.json({ error: { code: known.code, message: known.message, requestId } }, {
        status,
      });
    }
  };
}
