import assert from "node:assert/strict";
import { AIAgent } from "../_shared/application/ai-agent.ts";
import { noKnowledgeReply, SuggestReply } from "../_shared/application/ai-assistant.ts";
import { MockAIProvider } from "../_shared/infrastructure/mock-ai-provider.ts";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const matches = [{
  document_id: id,
  source_key: "synthetic/heating",
  title: "Synthetic heating",
  chunk_index: 0,
  content: "Учебная справка об отоплении.",
  distance: 0,
}];
Deno.test("agent executes allowed search and draft; sources grounded; no writes or sends", async () => {
  const calls: string[] = [];
  const useCase = new SuggestReply(
    {
      read: () =>
        Promise.resolve([{ direction: "INBOUND", content: "Подготовить заявку на отопление" }]),
    },
    new MockAIProvider(),
    {
      execute: (query) => {
        calls.push(query);
        return Promise.resolve(matches);
      },
    },
  );
  const result = await useCase.execute({ id, role: "MANAGER" }, id);
  assert.equal(calls.length, 1);
  assert.equal(result.sources[0].documentId, id);
  assert.match(result.suggestedReply, /Учебная справка/);
  assert.equal(result.leadDraft?.priority, "NORMAL");
  assert.deepEqual(Object.keys(result.leadDraft!).sort(), ["description", "priority"]);
  // Only read/search capabilities were injected: creating leads and sending are unavailable.
  assert.deepEqual(matches, [{
    document_id: id,
    source_key: "synthetic/heating",
    title: "Synthetic heating",
    chunk_index: 0,
    content: "Учебная справка об отоплении.",
    distance: 0,
  }]);
});
Deno.test("agent rejects unknown tools, malformed arguments and excessive calls before execution", async () => {
  const search = { name: "searchKnowledge", arguments: { query: "отопление" } };
  const invalid = [
    { calls: [search, { name: "createLead", arguments: {} }] },
    { calls: [search, search, search] },
    { calls: [search, search] },
    ...[null, [], "text", {}, { query: "" }, { query: 1 }, { query: "a".repeat(1601) }, {
      query: "a",
      extra: true,
    }].map((args) => ({ calls: [{ name: "searchKnowledge", arguments: args }] })),
    ...[
      null,
      [],
      { description: "a", priority: ["NORMAL"] },
      { description: "a", priority: "LOW" },
      { description: "", priority: "NORMAL" },
      { description: "a", priority: "NORMAL", price: 100 },
    ].map((args) => ({ calls: [search, { name: "suggestLead", arguments: args }] })),
    { calls: [], extra: true },
  ];
  for (const plan of invalid) {
    let executed = 0;
    const agent = new AIAgent({ generate: () => Promise.resolve(JSON.stringify(plan)) }, {
      execute: () => {
        executed++;
        return Promise.resolve(matches);
      },
    });
    await assert.rejects(() => agent.execute("Синтетический запрос"), { code: "INTERNAL" });
    assert.equal(executed, 0);
  }
});
Deno.test("agent handles no knowledge and search-only choice without creating a draft", async () => {
  let planned = 0;
  const provider = new MockAIProvider();
  const result = await new SuggestReply(
    { read: () => Promise.resolve([{ direction: "INBOUND", content: "отопление" }]) },
    {
      generate: (prompt) => {
        assert.ok(prompt.includes('"mode":"agent-plan"'));
        planned++;
        return provider.generate(prompt);
      },
    },
    { execute: () => Promise.resolve([]) },
  ).execute({ id, role: "ADMIN" }, id);
  assert.equal(planned, 1);
  assert.equal(result.leadDraft, undefined);
  assert.deepEqual(result.sources, []);
  assert.equal(result.suggestedReply, noKnowledgeReply);
});
