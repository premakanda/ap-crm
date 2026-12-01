import assert from "node:assert/strict";
import {
  chunkDocument,
  embeddingDimensions,
  embeddingModel,
  ImportKnowledge,
  requireEmbedding,
} from "../_shared/application/knowledge.ts";
import { MockEmbeddingProvider } from "../_shared/infrastructure/mock-embedding-provider.ts";

Deno.test("Knowledge chunking keeps nonempty paragraphs, normalizes CRLF and bounds Unicode chunks", () => {
  assert.deepEqual(chunkDocument(" \r\n\r\nПервый абзац\r\n\r\n Второй абзац \r\n"), [
    "Первый абзац",
    "Второй абзац",
  ]);
  assert.deepEqual(chunkDocument("\n \n"), []);
  const chunks = chunkDocument("А".repeat(1001) + "\n\n" + "💧".repeat(1001));
  assert.deepEqual(chunks.map((chunk) => Array.from(chunk).length), [1000, 1, 1000, 1]);
  assert.throws(() => chunkDocument("test", 0));
});
Deno.test("Mock embeddings are deterministic, finite, normalized and exactly pinned to one model/dimension", async () => {
  const provider = new MockEmbeddingProvider();
  assert.equal(provider.modelId, embeddingModel);
  assert.equal(provider.dimensions, embeddingDimensions);
  const first = await provider.embed("Синтетическое отопление радиаторы");
  assert.deepEqual(
    first,
    await new MockEmbeddingProvider().embed("Синтетическое отопление радиаторы"),
  );
  assert.equal(first.length, 32);
  assert.ok(first.every(Number.isFinite));
  assert.ok(Math.abs(Math.hypot(...first) - 1) < 1e-10);
  assert.notDeepEqual(first, await provider.embed("водоснабжение трубы"));
  assert.throws(() => provider.embed(" "));
  for (const invalid of [[], Array(32).fill(0), Array(32).fill(NaN), Array(31).fill(1)]) {
    assert.throws(() => requireEmbedding(invalid));
  }
});
Deno.test("Knowledge import rejects an incompatible model before storage access", () => {
  const store = {
    replace: () => {
      throw new Error("must not write");
    },
    search: () => Promise.resolve([]),
  };
  assert.throws(
    () =>
      new ImportKnowledge(store, {
        modelId: "another-model",
        dimensions: 32,
        embed: () => Promise.resolve([]),
      }),
    /Incompatible embedding model/,
  );
});
