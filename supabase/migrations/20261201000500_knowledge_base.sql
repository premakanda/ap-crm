begin;
create schema if not exists extensions;
create schema if not exists crm_private;
create extension if not exists vector with schema extensions;

create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check (length(btrim(source_key)) between 1 and 200),
  title text not null check (length(btrim(title)) between 1 and 200),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  embedding_model text not null check (embedding_model = 'mock-fnv1a-32-v1'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null check (length(btrim(content)) between 1 and 1000),
  embedding extensions.vector(32) not null check (extensions.vector_norm(embedding) > 0),
  unique (document_id, chunk_index)
);
alter table public.knowledge_documents enable row level security;
alter table public.knowledge_documents force row level security;
alter table public.knowledge_chunks enable row level security;
alter table public.knowledge_chunks force row level security;
revoke all on public.knowledge_documents, public.knowledge_chunks from public, anon, authenticated;
grant select, insert, update, delete on public.knowledge_documents, public.knowledge_chunks to service_role;
grant usage on schema crm_private, extensions to service_role;
-- No browser policies. Even an accidental grant must not expose knowledge rows.

create function crm_private.replace_knowledge_document(
  p_source text, p_title text, p_hash text, p_model text, p_chunks jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_document public.knowledge_documents;
begin
  if p_model is distinct from 'mock-fnv1a-32-v1' or p_chunks is null
    or jsonb_typeof(p_chunks) <> 'array' then
    raise exception using errcode='22023', message='Invalid knowledge model or chunks';
  end if;
  if jsonb_array_length(p_chunks) not between 1 and 200 then
    raise exception using errcode='22023', message='Invalid knowledge chunk count';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('knowledge:' || p_source, 0));
  select * into v_document from public.knowledge_documents where source_key=p_source for update;
  if v_document.id is not null and v_document.content_hash=p_hash and v_document.title=p_title
    and v_document.embedding_model=p_model then
    return jsonb_build_object('documentId',v_document.id,'changed',false);
  end if;
  insert into public.knowledge_documents(source_key,title,content_hash,embedding_model)
    values(p_source,p_title,p_hash,p_model)
    on conflict(source_key) do update set title=excluded.title,content_hash=excluded.content_hash,
      embedding_model=excluded.embedding_model,updated_at=clock_timestamp()
    returning * into v_document;
  delete from public.knowledge_chunks where document_id=v_document.id;
  -- A malformed chunk raises inside this statement and rolls back the entire document replacement.
  if exists(select 1 from jsonb_array_elements(p_chunks) item
    where jsonb_typeof(item->'content') is distinct from 'string'
       or jsonb_typeof(item->'embedding') is distinct from 'array') then
    raise exception using errcode='22023', message='Invalid knowledge chunk';
  end if;
  insert into public.knowledge_chunks(document_id,chunk_index,content,embedding)
    select v_document.id,(ordinality-1)::integer,item->>'content',(item->'embedding')::text::extensions.vector(32)
    from jsonb_array_elements(p_chunks) with ordinality as entries(item,ordinality);
  return jsonb_build_object('documentId',v_document.id,'changed',true);
end;
$$;

create function crm_private.search_knowledge_chunks(p_model text,p_query extensions.vector)
returns table(document_id uuid,source_key text,title text,chunk_index integer,content text,distance double precision)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_model is distinct from 'mock-fnv1a-32-v1' or p_query is null
    or extensions.vector_dims(p_query) <> 32 or extensions.vector_norm(p_query) <= 0 then
    raise exception using errcode='22023', message='Invalid knowledge search vector or model';
  end if;
  return query select d.id,d.source_key,d.title,c.chunk_index,c.content,
    c.embedding OPERATOR(extensions.<=>) p_query
    from public.knowledge_chunks c join public.knowledge_documents d on d.id=c.document_id
    where d.embedding_model=p_model
    order by c.embedding OPERATOR(extensions.<=>) p_query,d.source_key,c.chunk_index limit 3;
end;
$$;
revoke all on function crm_private.replace_knowledge_document(text,text,text,text,jsonb) from public,anon,authenticated;
revoke all on function crm_private.search_knowledge_chunks(text,extensions.vector) from public,anon,authenticated;
grant execute on function crm_private.replace_knowledge_document(text,text,text,text,jsonb) to service_role;
grant execute on function crm_private.search_knowledge_chunks(text,extensions.vector) to service_role;
commit;
