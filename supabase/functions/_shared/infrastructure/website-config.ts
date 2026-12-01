export function websiteSettings(get = (name: string) => Deno.env.get(name)) {
  const enabled = get("WEBSITE_API_ENABLED") || "false";
  if (!["true", "false"].includes(enabled)) throw new Error("Website API configuration is invalid");
  if (enabled === "false") return { enabled: false, origins: [] as string[], integrationKey: "" };
  const environment = get("APP_ENV") || "development";
  const integrationKey = get("WEBSITE_INTEGRATION_KEY") || "";
  const origins = (get("WEBSITE_ALLOWED_ORIGINS") || "").split(",").map((origin) => origin.trim());
  if (
    !["development", "production"].includes(environment) ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(integrationKey) || origins.some((origin) => {
      try {
        const url = new URL(origin);
        if (url.origin !== origin || url.hostname.includes("*")) return true;
        const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
        return environment === "production"
          ? url.protocol !== "https:" || loopback || !!url.port
          : url.protocol !== "http:" || !loopback;
      } catch {
        return true;
      }
    })
  ) throw new Error("Website API configuration is incomplete");
  return { enabled: true, origins, integrationKey };
}
