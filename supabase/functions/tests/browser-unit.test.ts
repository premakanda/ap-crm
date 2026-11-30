import assert from "node:assert/strict";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
import { changeLeadStatusHandler } from "../_shared/adapters/change-lead-status-http.ts";
import { BackendError } from "../_shared/domain/errors.ts";
const id = crypto.randomUUID();
function request(body: unknown, token = true) {
  return new Request("http://localhost/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer synthetic" } : {}),
    },
    body: JSON.stringify(body),
  });
}
Deno.test("Browser CORS permits local preflight without invoking application and rejects other origins", async () => {
  let called = 0;
  const handler = browserCors(() => {
    called++;
    return Promise.resolve(Response.json({}));
  });
  const response = await handler(
    new Request("http://localhost", {
      method: "OPTIONS",
      headers: { Origin: "http://127.0.0.1:5173" },
    }),
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:5173");
  assert.equal(
    (await handler(
      new Request("http://localhost", { headers: { Origin: "https://unknown.invalid" } }),
    )).status,
    403,
  );
  assert.equal(called, 0);
});
Deno.test("Change lead adapter checks authentication, strict input and safe failures before use case", async () => {
  let called = 0;
  const handler = changeLeadStatusHandler({
    authenticate: () => Promise.resolve({ id, role: "MANAGER" }),
    change: () => {
      called++;
      throw new Error("private diagnostic");
    },
    log: () => {},
  });
  assert.equal((await handler(request({}, false))).status, 401);
  for (
    const body of [
      { leadId: id, status: ["NEW"] },
      { leadId: id, status: null },
      { leadId: id, status: "OTHER" },
      { leadId: "bad", status: "NEW" },
      { leadId: id, status: "NEW", role: "ADMIN" },
      { leadId: id, status: "SCHEDULED", scheduledAt: 123 },
    ]
  ) assert.equal((await handler(request(body))).status, 400);
  assert.equal(called, 0);
  const response = await handler(request({ leadId: id, status: "QUALIFICATION" }));
  assert.equal(response.status, 500);
  assert.equal((await response.text()).includes("private diagnostic"), false);
  const denied = changeLeadStatusHandler({
    authenticate: () => {
      throw new BackendError("FORBIDDEN", "Staff access is required");
    },
    change: () => {
      throw new Error();
    },
    log: () => {},
  });
  assert.equal((await denied(request({ leadId: id, status: "NEW" }))).status, 403);
});
