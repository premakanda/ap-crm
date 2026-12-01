import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  noKnowledgeReply,
  ragMaxDistance,
  SuggestReply,
} from "../_shared/application/ai-assistant.ts";
import { SearchKnowledge } from "../_shared/application/knowledge.ts";
import type { KnowledgeMatch } from "../_shared/application/knowledge.ts";
import { MockAIProvider } from "../_shared/infrastructure/mock-ai-provider.ts";
import { MockEmbeddingProvider } from "../_shared/infrastructure/mock-embedding-provider.ts";
import { SupabaseKnowledgeSearch } from "../_shared/infrastructure/supabase-knowledge-search.ts";
const url = Deno.env.get("TEST_SUPABASE_URL");
const serviceKey = Deno.env.get("TEST_SUPABASE_SERVICE_KEY");
const anonKey = Deno.env.get("TEST_SUPABASE_ANON_KEY");
if (url !== "http://127.0.0.1:54321" || !serviceKey || !anonKey) {
  throw new Error("Local RAG test credentials required");
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const server = createClient(url, serviceKey, options);
const embeddings = new MockEmbeddingProvider();
const search = new SearchKnowledge(new SupabaseKnowledgeSearch(server), embeddings);
const actor = { id: crypto.randomUUID(), role: "MANAGER" as const };
const conversationId = crypto.randomUUID();
function checked<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error || result.data == null) {
    throw new Error("Local synthetic RAG fixture unavailable");
  }
  return result.data as NonNullable<T>;
}
Deno.test("RAG: pgvector RPC -> Top-3 -> existing prompt -> Mock -> factual source metadata", async () => {
  const document = checked(
    await server.from("knowledge_documents").select("id").eq("source_key", "synthetic/heating")
      .single(),
  );
  const chunk = checked(
    await server.from("knowledge_chunks").select("content").eq("document_id", document.id).eq(
      "chunk_index",
      1,
    ).single(),
  );
  let found: KnowledgeMatch[] = [];
  let prompt = "";
  const mock = new MockAIProvider();
  const useCase = new SuggestReply({
    read: () => Promise.resolve([{ direction: "INBOUND", content: chunk.content }]),
  }, {
    generate: (text) => {
      prompt = text;
      return mock.generate(text);
    },
  }, {
    execute: async (query) => {
      found = await search.execute(query);
      return found;
    },
  });
  const result = await useCase.execute(actor, conversationId);
  const relevant = found.filter((row) => row.distance <= ragMaxDistance);
  assert.ok(found.length > 0 && found.length <= 3);
  assert.ok(result.sources.length > 0);
  assert.deepEqual(
    result.sources,
    relevant.map((row) => ({
      documentId: row.document_id,
      sourceKey: row.source_key,
      title: row.title,
      chunkIndex: row.chunk_index,
    })),
  );
  const context = JSON.parse(
    prompt.slice(prompt.indexOf("\nDATA_JSON:\n") + "\nDATA_JSON:\n".length),
  );
  assert.equal(context.knowledge[0].content, chunk.content);
  assert.ok(!result.suggestedReply.includes(chunk.content.slice(0, 500)));
  assert.ok(!/учебн|база знаний|фрагмент/iu.test(result.suggestedReply));
  assert.ok(result.suggestedReply.includes("заявк"));
});
Deno.test("RAG: no relevant knowledge returns clarification without answer generation or invented sources", async () => {
  let generated = false;
  const useCase = new SuggestReply({
    read: () =>
      Promise.resolve([{ direction: "INBOUND", content: "квантовый нейтринный осциллятор" }]),
  }, {
    generate: (prompt) => {
      if (prompt.includes('"mode":"agent-plan"')) return new MockAIProvider().generate(prompt);
      generated = true;
      return Promise.resolve("must not generate");
    },
  }, search);
  const result = await useCase.execute(actor, conversationId);
  assert.deepEqual(result.sources, []);
  assert.equal(result.suggestedReply, noKnowledgeReply);
  assert.equal(generated, false);
});
Deno.test("RAG: AI denies missing JWT and search RPC denies anon and authenticated staff", async () => {
  const denied = await fetch(url + "/functions/v1/ai-assistant", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId }),
  });
  await denied.text();
  assert.equal(denied.status, 401);
  const browser = createClient(url, anonKey, options);
  const input = {
    p_model: embeddings.modelId,
    p_query: JSON.stringify(await embeddings.embed("Синтетическое отопление")),
  };
  const anonymous = await browser.rpc("search_knowledge", input);
  assert.ok(anonymous.error);
  assert.equal(anonymous.data, null);
  const email = Deno.env.get("TEST_STAFF_EMAIL"), password = Deno.env.get("TEST_STAFF_PASSWORD");
  if (!email || !password) throw new Error("Local test staff required");
  try {
    const session = await browser.auth.signInWithPassword({ email, password });
    assert.equal(session.error, null);
    const authenticated = await browser.rpc("search_knowledge", input);
    assert.ok(authenticated.error);
    assert.equal(authenticated.data, null);
  } finally {
    const result = await browser.auth.signOut({ scope: "local" });
    assert.equal(result.error, null);
  }
});
