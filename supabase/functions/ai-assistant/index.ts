import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { SuggestReply } from "../_shared/application/ai-assistant.ts";
import { aiAssistantHandler } from "../_shared/adapters/ai-assistant-http.ts";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
import { configuredAIProvider } from "../_shared/infrastructure/ai-provider-config.ts";
import { corsOrigins, securityRuntime } from "../_shared/infrastructure/security-runtime.ts";
import { SupabaseAIReader } from "../_shared/infrastructure/supabase-ai-reader.ts";
import { SupabaseRepositories } from "../_shared/infrastructure/supabase-repositories.ts";
import { BackendError } from "../_shared/domain/errors.ts";
import { SearchKnowledge } from "../_shared/application/knowledge.ts";
import { MockEmbeddingProvider } from "../_shared/infrastructure/mock-embedding-provider.ts";
import { SupabaseKnowledgeSearch } from "../_shared/infrastructure/supabase-knowledge-search.ts";
const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anonKey || !serviceKey) throw new Error("Backend environment is incomplete");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, anonKey, options);
const server = createClient(url, serviceKey, options);
const staff = new SupabaseRepositories(server);
const security = securityRuntime("ai-assistant");
const useCase = new SuggestReply(
  new SupabaseAIReader(server),
  configuredAIProvider(),
  new SearchKnowledge(new SupabaseKnowledgeSearch(server), new MockEmbeddingProvider()),
);
Deno.serve(browserCors(
  security.protect(aiAssistantHandler({
    authenticate: async (token) => {
      const { data, error } = await auth.auth.getUser(token);
      if (error || !data.user) throw new BackendError("UNAUTHORIZED", "Authentication is required");
      const actor = await staff.findById(data.user.id);
      if (!actor) throw new BackendError("FORBIDDEN", "Staff access is required");
      return security.actor(actor);
    },
    suggest: (actor, id) => useCase.execute(actor, id),
    log: security.log,
  })),
  corsOrigins(),
));
