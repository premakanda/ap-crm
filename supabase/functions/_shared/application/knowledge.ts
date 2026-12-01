import { BackendError } from "../domain/errors.ts";
export const embeddingModel = "mock-fnv1a-32-v1";
export const embeddingDimensions = 32;
export const chunkSize = 1000;
export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dimensions: number;
  embed(text: string): Promise<number[]>;
}
export interface KnowledgeDocument {
  sourceKey: string;
  title: string;
  content: string;
}
export interface KnowledgeReplacement {
  sourceKey: string;
  title: string;
  hash: string;
  model: string;
  chunks: { content: string; embedding: number[] }[];
}
export interface KnowledgeMatch {
  document_id: string;
  source_key: string;
  title: string;
  chunk_index: number;
  content: string;
  distance: number;
}
export interface KnowledgeStore {
  replace(document: KnowledgeReplacement): Promise<{ documentId: string; changed: boolean }>;
  search(model: string, vector: number[]): Promise<KnowledgeMatch[]>;
}
export function chunkDocument(content: string, maxSize = chunkSize): string[] {
  if (!Number.isInteger(maxSize) || maxSize < 1 || maxSize > chunkSize) {
    throw new BackendError("VALIDATION", "Invalid chunk size");
  }
  const result: string[] = [];
  for (
    const paragraph of content.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").split(/\n\s*\n/)
  ) {
    const chars = Array.from(paragraph.trim());
    for (let i = 0; i < chars.length; i += maxSize) {
      const chunk = chars.slice(i, i + maxSize).join("").trim();
      if (chunk) result.push(chunk);
    }
  }
  return result;
}
function requireProvider(provider: EmbeddingProvider) {
  if (provider.modelId !== embeddingModel || provider.dimensions !== embeddingDimensions) {
    throw new BackendError("VALIDATION", "Incompatible embedding model");
  }
}
export function requireEmbedding(vector: number[]): number[] {
  if (
    vector.length !== embeddingDimensions || vector.some((value) => !Number.isFinite(value)) ||
    !vector.some((value) => value !== 0)
  ) throw new BackendError("VALIDATION", "Invalid embedding vector");
  return vector;
}
export class ImportKnowledge {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly provider: EmbeddingProvider,
  ) {
    requireProvider(provider);
  }
  async execute(document: KnowledgeDocument) {
    if (
      !document.sourceKey.trim() || document.sourceKey.length > 200 || !document.title.trim() ||
      document.title.length > 200 || document.content.length > 100000
    ) throw new BackendError("VALIDATION", "Invalid knowledge document");
    const content = document.content.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").trim();
    const chunks = chunkDocument(content);
    if (!chunks.length || chunks.length > 200) {
      throw new BackendError("VALIDATION", "Invalid knowledge chunk count");
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    const prepared = await Promise.all(
      chunks.map(async (text) => ({
        content: text,
        embedding: requireEmbedding(await this.provider.embed(text)),
      })),
    );
    return this.store.replace({
      sourceKey: document.sourceKey,
      title: document.title,
      hash,
      model: this.provider.modelId,
      chunks: prepared,
    });
  }
}
export class SearchKnowledge {
  constructor(
    private readonly store: Pick<KnowledgeStore, "search">,
    private readonly provider: EmbeddingProvider,
  ) {
    requireProvider(provider);
  }
  async execute(query: string) {
    if (!query.trim() || query.length > 4000) {
      throw new BackendError("VALIDATION", "Invalid knowledge query");
    }
    return this.store.search(
      this.provider.modelId,
      requireEmbedding(await this.provider.embed(query)),
    );
  }
}
