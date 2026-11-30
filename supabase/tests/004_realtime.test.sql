begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(3);
select ok(exists(select 1 from pg_publication where pubname = 'supabase_realtime'), 'Realtime publication exists');
select ok(exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'), 'Messages published');
select ok(exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'), 'Conversations published');
select * from finish();
rollback;
