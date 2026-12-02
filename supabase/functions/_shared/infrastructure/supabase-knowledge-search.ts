import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import type { KnowledgeMatch } from "../application/knowledge.ts";
import { BackendError } from "../domain/errors.ts";
export class SupabaseKnowledgeSearch {
  constructor(private readonly server: SupabaseClient) {}
  async search(model: string, vector: number[]): Promise<KnowledgeMatch[]> {
    const { data, error } = await this.server.rpc("search_knowledge", {
      p_model: model,
      p_query: JSON.stringify(vector),
    }).abortSignal(AbortSignal.timeout(2500));
    if (error || !Array.isArray(data)) {
      throw new BackendError("INTERNAL", "Knowledge search is unavailable");
    }
    const matches = data as KnowledgeMatch[];
    return Deno.env.get("APP_ENV") === "production"
      ? matches.filter((match) => !match.source_key.startsWith("synthetic/"))
      : matches;
  }
}
