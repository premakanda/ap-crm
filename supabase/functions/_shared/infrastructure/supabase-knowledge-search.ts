import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import type { KnowledgeMatch } from "../application/knowledge.ts";
import { BackendError } from "../domain/errors.ts";
export class SupabaseKnowledgeSearch {
  constructor(private readonly server: SupabaseClient) {}
  async search(model: string, vector: number[]): Promise<KnowledgeMatch[]> {
    const { data, error } = await this.server.rpc("search_knowledge", {
      p_model: model,
      p_query: JSON.stringify(vector),
    });
    if (error || !Array.isArray(data)) {
      throw new BackendError("INTERNAL", "Knowledge search is unavailable");
    }
    return data as KnowledgeMatch[];
  }
}
