import assert from "node:assert/strict";
import { importApprovedKnowledge } from "../../../scripts/knowledge.ts";
import {
  embeddingModel,
  ImportKnowledge,
  SearchKnowledge,
} from "../_shared/application/knowledge.ts";
import { MockEmbeddingProvider } from "../_shared/infrastructure/mock-embedding-provider.ts";
import { LocalPostgres } from "../_shared/infrastructure/local-postgres.ts";
import { PostgresKnowledgeStore } from "../_shared/infrastructure/postgres-knowledge.ts";

Deno.test("Knowledge: one isolated DB, import/update/search and server-only security", async (t) => {
  const name = "ap_crm_s08_" + crypto.randomUUID().replaceAll("-", "");
  const admin = new LocalPostgres();
  const database = new LocalPostgres(name);
  let created = false;
  let oid = "";
  const step = async (label: string, action: () => Promise<void>) => {
    if (!await t.step(label, action)) throw new Error("Knowledge verification step failed");
  };
  try {
    await admin.query(`create database ${name} template template0;`);
    created = true;
    oid = await admin.query(`select oid from pg_database where datname='${name}';`);
    if (!/^\d+$/.test(oid)) throw new Error("Cannot record owned test DB identity");
    await database.query(
      await Deno.readTextFile(
        new URL("../../migrations/20261201000500_knowledge_base.sql", import.meta.url),
      ),
    );
    const store = new PostgresKnowledgeStore(database.query);
    const provider = new MockEmbeddingProvider();
    const importer = new ImportKnowledge(store, provider);
    const search = new SearchKnowledge(store, provider);
    const doc = () =>
      database.query(
        "select row_to_json(d) from knowledge_documents d where source_key='synthetic/heating';",
      ).then(JSON.parse);
    const chunkIds = () =>
      database.query(
        "select json_agg(c.id order by c.chunk_index) from knowledge_chunks c join knowledge_documents d on d.id=c.document_id where d.source_key='synthetic/heating';",
      ).then(JSON.parse);
    let importedId = "";
    await step(
      "only the two new tables, pgvector and four approved synthetic sources",
      async () => {
        assert.deepEqual(
          JSON.parse(
            await database.query(
              "select json_agg(tablename order by tablename) from pg_tables where schemaname='public';",
            ),
          ),
          ["knowledge_chunks", "knowledge_documents"],
        );
        const results = await importApprovedKnowledge(database);
        assert.equal(results.length, 4);
        assert.ok(results.every((row) => row.changed));
        assert.equal(await database.query("select count(*) from knowledge_documents;"), "4");
        assert.equal(await database.query("select count(*) from knowledge_chunks;"), "12");
        importedId = (await doc()).id;
      },
    );
    await step(
      "reimport preserves IDs, timestamps and chunk count without duplicates",
      async () => {
        const before = await doc(), ids = await chunkIds();
        assert.ok((await importApprovedKnowledge(database)).every((row) => !row.changed));
        assert.deepEqual(await doc(), before);
        assert.deepEqual(await chunkIds(), ids);
        assert.equal(await database.query("select count(*) from knowledge_chunks;"), "12");
      },
    );
    await step("Top-3 cosine search returns the expected fragment with its source", async () => {
      const content = await database.query(
        "select c.content from knowledge_chunks c join knowledge_documents d on d.id=c.document_id where d.source_key='synthetic/heating' and c.chunk_index=1;",
      );
      const found = await search.execute(content);
      assert.equal(found.length, 3);
      assert.equal(found[0].source_key, "synthetic/heating");
      assert.equal(found[0].content, content);
      assert.ok(Math.abs(found[0].distance) < 1e-6);
      assert.ok(
        found.every((row, index) =>
          row.title && row.document_id && (!index || row.distance >= found[index - 1].distance)
        ),
      );
    });
    await step(
      "document update replaces chunks atomically, including quotes, and preserves document identity",
      async () => {
        const ids = await chunkIds();
        const result = await importer.execute({
          sourceKey: "synthetic/heating",
          title: "Учебное отопление",
          content:
            "Обновлённый синтетический раздел.\n\nРадиаторы отопление: 'пример', без реальных объектов.",
        });
        assert.equal(result.documentId, importedId);
        assert.equal(result.changed, true);
        const updated = await chunkIds();
        assert.equal(updated.length, 2);
        assert.ok(updated.every((id: string) => !ids.includes(id)));
        assert.equal(
          (await search.execute("Радиаторы отопление: 'пример', без реальных объектов."))[0]
            .source_key,
          "synthetic/heating",
        );
      },
    );
    await step(
      "failed replacement rolls back metadata and all chunks; mixed model/dimensions rejected",
      async () => {
        const before = await doc(), ids = await chunkIds();
        const good = await provider.embed("Синтетический фрагмент");
        await assert.rejects(() =>
          store.replace({
            sourceKey: "synthetic/heating",
            title: "Must rollback",
            hash: "f".repeat(64),
            model: embeddingModel,
            chunks: [{ content: "valid", embedding: good }, {
              content: "invalid",
              embedding: Array(32).fill(0),
            }],
          })
        );
        assert.deepEqual(await doc(), before);
        assert.deepEqual(await chunkIds(), ids);
        await assert.rejects(() => store.search("different-model", good));
        await assert.rejects(() => store.search(embeddingModel, [1, 2]));
        await assert.rejects(() =>
          store.replace({
            sourceKey: "synthetic/heating",
            title: "Must rollback",
            hash: "e".repeat(64),
            model: embeddingModel,
            chunks: [{ content: "bad dimensions", embedding: [1, 2] }],
          })
        );
        assert.deepEqual(await doc(), before);
        assert.deepEqual(await chunkIds(), ids);
      },
    );
    for (const role of ["anon", "authenticated"]) {
      await step(
        `${role}: direct read/write and functions denied; RLS survives accidental grants`,
        async () => {
          const vector = "[1," + Array(31).fill(0).join(",") + "]";
          await database.query(`begin; set local role ${role};
          do $$ declare command text; begin
            if current_user <> '${role}' or (select rolbypassrls or rolsuper from pg_roles where rolname=current_user) then raise exception 'Invalid security test role'; end if;
            if pg_has_role(current_user,'service_role','MEMBER') then raise exception 'Unexpected service membership'; end if;
            foreach command in array array[
              'select * from knowledge_documents','select * from knowledge_chunks',
              'insert into knowledge_documents(source_key,title,content_hash,embedding_model) values(''forged'',''forged'',repeat(''a'',64),''mock-fnv1a-32-v1'')',
              'insert into knowledge_chunks(document_id,chunk_index,content,embedding) values(''${importedId}'',999,''forged'',''${vector}'')',
              'update knowledge_documents set title=''forged''','update knowledge_chunks set content=''forged''',
              'delete from knowledge_documents','delete from knowledge_chunks'
            ] loop
              begin execute command; raise exception 'Unexpected browser table access'; exception when insufficient_privilege then null; end;
            end loop;
          end $$; reset role;
          grant select,insert,update,delete on knowledge_documents,knowledge_chunks to ${role};
          grant usage on schema extensions,crm_private to ${role};
          set local role ${role};
          do $$ declare affected integer; begin
            if (select count(*) from knowledge_documents) <> 0 or (select count(*) from knowledge_chunks) <> 0 then raise exception 'RLS read bypass'; end if;
            begin insert into knowledge_documents(source_key,title,content_hash,embedding_model) values('forged','forged',repeat('a',64),'mock-fnv1a-32-v1'); raise exception 'RLS insert bypass'; exception when insufficient_privilege then null; end;
            begin insert into knowledge_chunks(document_id,chunk_index,content,embedding) values('${importedId}',999,'forged','${vector}'); raise exception 'RLS chunk insert bypass'; exception when insufficient_privilege then null; end;
            update knowledge_documents set title='forged'; get diagnostics affected=row_count; if affected<>0 then raise exception 'RLS update bypass'; end if;
            update knowledge_chunks set content='forged'; get diagnostics affected=row_count; if affected<>0 then raise exception 'RLS chunk update bypass'; end if;
            delete from knowledge_chunks; get diagnostics affected=row_count; if affected<>0 then raise exception 'RLS delete bypass'; end if;
            delete from knowledge_documents; get diagnostics affected=row_count; if affected<>0 then raise exception 'RLS document delete bypass'; end if;
            begin perform crm_private.search_knowledge_chunks('mock-fnv1a-32-v1','${vector}'); raise exception 'Unexpected search execute'; exception when insufficient_privilege then null; end;
            begin perform crm_private.replace_knowledge_document('forged','forged',repeat('a',64),'mock-fnv1a-32-v1','[]'); raise exception 'Unexpected import execute'; exception when insufficient_privilege then null; end;
          end $$; rollback;`);
          assert.equal(await database.query("select count(*) from knowledge_documents;"), "4");
        },
      );
    }
  } finally {
    if (created) {
      const actualOid = await admin.query(`select oid from pg_database where datname='${name}';`);
      if (!oid || actualOid !== oid) {
        throw new Error("Refusing cleanup: owned test DB identity changed");
      }
      await admin.query(`drop database ${name};`);
      console.log("Removed only the test database created by this process (name and OID verified)");
    }
  }
});
