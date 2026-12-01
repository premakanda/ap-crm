import type { EmbeddingProvider } from "../application/knowledge.ts";
import { embeddingDimensions, embeddingModel } from "../application/knowledge.ts";
import { BackendError } from "../domain/errors.ts";
// Deterministic hashed bag-of-words. No semantic-quality claims and no external I/O.
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly modelId = embeddingModel;
  readonly dimensions = embeddingDimensions;
  embed(text: string): Promise<number[]> {
    const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!tokens.length) throw new BackendError("VALIDATION", "Text has no embedding tokens");
    const vector: number[] = Array(this.dimensions).fill(0);
    for (const token of tokens) {
      let hash = 2166136261;
      for (const char of token) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0;
      vector[hash % this.dimensions]++;
    }
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    return Promise.resolve(vector.map((value) => value / norm));
  }
}
