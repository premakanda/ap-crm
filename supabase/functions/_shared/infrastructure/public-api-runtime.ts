import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { Crm } from "../application/crm.ts";
import { servicePrices } from "./price-list-data.ts";
import { websiteLeadHandler } from "../adapters/website-http.ts";
import { requestLimit, safeErrorLog } from "../adapters/production-security.ts";
import { BackendError } from "../domain/errors.ts";
import { SupabaseRepositories } from "./supabase-repositories.ts";
import { SupabaseWebsiteStore } from "./supabase-website.ts";
import { websiteSettings } from "./website-config.ts";
import { MockAIProvider } from "./mock-ai-provider.ts";
import { WebChat } from "../application/web-chat.ts";
import { webChatHandler } from "../adapters/web-chat-http.ts";
import { SupabaseWebChatStore } from "./supabase-web-chat.ts";
import { notificationRuntime } from "./lead-notifications.ts";
import { SearchKnowledge } from "../application/knowledge.ts";
import { SupabaseKnowledgeSearch } from "./supabase-knowledge-search.ts";
import { MockEmbeddingProvider } from "./mock-embedding-provider.ts";
import { configuredAIProvider } from "./ai-provider-config.ts";
import { safeAITrace } from "./ai-observability.ts";

export function publicApiHandler() {
  const settings = websiteSettings();
  if (!settings.enabled) {
    return websiteLeadHandler({
      ...settings,
      limit: async () => {},
      submit: async () => {},
      log: safeErrorLog,
    });
  } else {
    const client = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const notifications = notificationRuntime(client);
    const crm = new Crm(
      new SupabaseRepositories(client),
      { now: () => new Date().toISOString() },
      {
        next: () => crypto.randomUUID(),
      },
      new SupabaseWebsiteStore(client, settings.integrationKey),
      new MockAIProvider(),
      notifications,
    );
    const consume = async (key: string, maximum: number) => {
      const { data, error } = await client.rpc("consume_request_limit", {
        p_key_hash: key,
        p_limit: maximum,
      })
        .abortSignal(AbortSignal.timeout(3000));
      if (error || typeof data !== "boolean") {
        throw new BackendError("UNAVAILABLE", "Request guard unavailable");
      }
      return data;
    };
    const chat = webChatHandler({
      ...settings,
      chat: new WebChat(
        new SupabaseWebChatStore(client, settings.integrationKey),
        configuredAIProvider(),
        new SearchKnowledge(new SupabaseKnowledgeSearch(client), new MockEmbeddingProvider()),
        crm,
        notifications,
        (event) =>
          event
            ? safeAITrace(event)
            : safeErrorLog({ requestId: crypto.randomUUID(), code: "UNAVAILABLE", status: 503 }),
        Deno.env.get("APP_ENV") === "production" ? [] : servicePrices,
      ),
      limit: (subject, maximum) =>
        requestLimit(consume, subject + ":" + settings.integrationKey, maximum),
      log: safeErrorLog,
    });
    const leads = websiteLeadHandler({
      ...settings,
      limit: () =>
        requestLimit(
          async (key, limit) => {
            const { data, error } = await client.rpc("consume_request_limit", {
              p_key_hash: key,
              p_limit: limit,
            }).abortSignal(AbortSignal.timeout(3000));
            if (error || typeof data !== "boolean") {
              throw new BackendError("UNAVAILABLE", "Request guard unavailable");
            }
            return data;
          },
          `website-public:${settings.integrationKey}`,
          30,
        ),
      submit: (key, input) => crm.submitWebsiteLead(key, { ...input }),
      log: safeErrorLog,
    });
    return (request: Request) =>
      new URL(request.url).pathname.includes("/v1/chat/") ? chat(request) : leads(request);
  }
}
