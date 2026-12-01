import {
  ImportKnowledge,
  SearchKnowledge,
} from "../supabase/functions/_shared/application/knowledge.ts";
import { MockEmbeddingProvider } from "../supabase/functions/_shared/infrastructure/mock-embedding-provider.ts";
import { PostgresKnowledgeStore } from "../supabase/functions/_shared/infrastructure/postgres-knowledge.ts";
import { LocalPostgres } from "../supabase/functions/_shared/infrastructure/local-postgres.ts";

const approvedFiles = ["heating.md", "water-supply.md", "sewerage.md", "plumbing.md"];
const directory = new URL("../knowledge/synthetic/", import.meta.url);
export async function importApprovedKnowledge(database: LocalPostgres) {
  const manifest = JSON.parse(await Deno.readTextFile(new URL("sources.json", directory)));
  if (manifest.synthetic !== true || manifest.documents?.length !== 4) {
    throw new Error("Approved synthetic manifest required");
  }
  const files = manifest.documents.map((entry: { file: string }) => entry.file);
  if (new Set(files).size !== 4 || files.some((file: string) => !approvedFiles.includes(file))) {
    throw new Error("Unapproved knowledge source");
  }
  const importer = new ImportKnowledge(
    new PostgresKnowledgeStore(database.query),
    new MockEmbeddingProvider(),
  );
  const results = [];
  for (const entry of manifest.documents) {
    if (entry.sourceKey !== "synthetic/" + entry.file.replace(/\.md$/, "")) {
      throw new Error("Invalid synthetic source identity");
    }
    results.push(
      await importer.execute({
        sourceKey: entry.sourceKey,
        title: entry.title,
        content: await Deno.readTextFile(new URL(entry.file, directory)),
      }),
    );
  }
  return results;
}
if (import.meta.main) {
  try {
    const flags = Deno.args.filter((arg) => arg.startsWith("--database="));
    const args = Deno.args.filter((arg) => !arg.startsWith("--database="));
    if (flags.length > 1) throw new Error("Use one database");
    const database = new LocalPostgres(flags[0]?.slice("--database=".length));
    if (args.length === 1 && args[0] === "import") {
      const results = await importApprovedKnowledge(database);
      console.log(
        JSON.stringify({
          documents: results.length,
          changed: results.filter((result) => result.changed).length,
        }),
      );
    } else if (args.length === 2 && args[0] === "search") {
      const search = new SearchKnowledge(
        new PostgresKnowledgeStore(database.query),
        new MockEmbeddingProvider(),
      );
      console.log(JSON.stringify(await search.execute(args[1]), null, 2));
    } else throw new Error("Usage: knowledge.ts import | search <query> [--database=postgres]");
  } catch {
    console.error(
      "Knowledge command failed. Check the local Docker context, migration and approved source files; details withheld.",
    );
    Deno.exit(1);
  }
}
