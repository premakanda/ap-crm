alter table public.customers add column deleted_at timestamptz;

-- Keep staff read access for linked leads and conversations, and publish contact changes.
alter publication supabase_realtime add table public.customers;
