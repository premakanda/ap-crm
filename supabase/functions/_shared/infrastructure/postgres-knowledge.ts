import type { KnowledgeReplacement, KnowledgeStore } from "../application/knowledge.ts";
// Values are SQL literals, never identifiers. standard_conforming_strings is fixed per transaction.
function literal(value: string) {
  return "'" + value.replaceAll("'", "''") + "'";
}
export class PostgresKnowledgeStore implements KnowledgeStore {
  constructor(private readonly query: (sql: string) => Promise<string>) {}
  async replace(document: KnowledgeReplacement) {
    const output = await this.query(
      `begin; set local standard_conforming_strings=on; set local role service_role;
      select crm_private.replace_knowledge_document(${literal(document.sourceKey)},${
        literal(document.title)
      },${literal(document.hash)},${literal(document.model)},${
        literal(JSON.stringify(document.chunks))
      }::jsonb); commit;`,
    );
    return JSON.parse(output) as { documentId: string; changed: boolean };
  }
  async search(model: string, vector: number[]) {
    const output = await this.query(
      `begin; set local standard_conforming_strings=on; set local role service_role;
      select coalesce(jsonb_agg(to_jsonb(match)), '[]'::jsonb) from crm_private.search_knowledge_chunks(${
        literal(model)
      },${literal(JSON.stringify(vector))}::extensions.vector) match; commit;`,
    );
    return JSON.parse(output);
  }
}
