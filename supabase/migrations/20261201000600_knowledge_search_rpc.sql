begin;
-- Only this thin wrapper is visible to PostgREST. It does not elevate the caller.
create function public.search_knowledge(p_model text,p_query extensions.vector)
returns table(document_id uuid,source_key text,title text,chunk_index integer,content text,distance double precision)
language sql stable security invoker set search_path = '' as $$
  select * from crm_private.search_knowledge_chunks(p_model,p_query);
$$;
revoke all on function public.search_knowledge(text,extensions.vector) from public,anon,authenticated;
grant execute on function public.search_knowledge(text,extensions.vector) to service_role;
notify pgrst,'reload schema';
commit;
