const origins = new Set([
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
]);
export function browserCors(
  handler: (request: Request) => Promise<Response>,
  allowedOrigins?: string[],
) {
  const allowed = allowedOrigins ? new Set(allowedOrigins) : origins;
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("Origin");
    if (origin && !allowed.has(origin)) {
      return new Response(null, {
        status: 403,
        headers: { Vary: "Origin", "Cache-Control": "no-store" },
      });
    }
    const headers = new Headers({ Vary: "Origin" });
    if (origin) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set(
        "Access-Control-Allow-Headers",
        "authorization, apikey, content-type, x-client-info",
      );
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const response = await handler(request);
    for (const [key, value] of headers) response.headers.set(key, value);
    return response;
  };
}
