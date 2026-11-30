begin;

create schema if not exists crm_private;
revoke all on schema crm_private from public;
grant usage on schema crm_private to authenticated;

create function crm_private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_at := old.created_at;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  role text not null check (role in ('ADMIN', 'MANAGER')),
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customer_channels (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  channel text not null check (channel ~ '^[A-Z][A-Z0-9_]*$'),
  integration_key text not null check (length(btrim(integration_key)) > 0),
  external_user_id text not null check (length(btrim(external_user_id)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel, integration_key, external_user_id)
);
create index customer_channels_customer_idx on public.customer_channels(customer_id);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  channel text not null check (channel ~ '^[A-Z][A-Z0-9_]*$'),
  integration_key text not null check (length(btrim(integration_key)) > 0),
  external_chat_id text check (external_chat_id is null or length(btrim(external_chat_id)) > 0),
  status text not null default 'OPEN' check (status in ('OPEN', 'WAITING_CUSTOMER', 'CLOSED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (channel <> 'TELEGRAM' or external_chat_id is not null),
  unique (channel, integration_key, external_chat_id),
  unique (id, channel)
);
create index conversations_customer_idx on public.conversations(customer_id);
create index conversations_status_idx on public.conversations(status, created_at);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  -- Composite FK makes the Telegram-specific CHECK verifiable within this row.
  channel text not null,
  direction text not null check (direction in ('INBOUND', 'OUTBOUND')),
  author_type text not null check (author_type in ('CUSTOMER', 'STAFF', 'SYSTEM')),
  author_profile_id uuid references public.profiles(id) on delete restrict,
  content text not null check (length(btrim(content)) > 0),
  external_message_id text check (external_message_id is null or length(btrim(external_message_id)) > 0),
  delivery_status text check (delivery_status in ('PENDING', 'SENT', 'FAILED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (conversation_id, channel) references public.conversations(id, channel) on delete restrict,
  check (direction <> 'INBOUND' or channel <> 'TELEGRAM' or external_message_id is not null),
  check ((direction = 'OUTBOUND' and delivery_status is not null) or
         (direction = 'INBOUND' and delivery_status is null)),
  check ((author_type = 'STAFF' and author_profile_id is not null) or
         (author_type <> 'STAFF' and author_profile_id is null)),
  check ((direction = 'INBOUND' and author_type = 'CUSTOMER') or
         (direction = 'OUTBOUND' and author_type in ('STAFF', 'SYSTEM')))
);
create unique index messages_external_id_idx on public.messages(conversation_id, external_message_id)
  where external_message_id is not null;
create index messages_history_idx on public.messages(conversation_id, created_at, id);
create index messages_author_idx on public.messages(author_profile_id) where author_profile_id is not null;

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  source text not null check (length(btrim(source)) > 0),
  description text not null check (length(btrim(description)) > 0),
  status text not null default 'NEW' check (status in
    ('NEW', 'QUALIFICATION', 'NEGOTIATION', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  priority text not null default 'NORMAL' check (priority in ('NORMAL', 'HIGH', 'URGENT')),
  service_category text check (service_category in
    ('HEATING', 'WATER_SUPPLY', 'SEWERAGE', 'PLUMBING_FIXTURES', 'OTHER', 'UNKNOWN')),
  object_type text,
  locality text,
  address text,
  estimated_price numeric(12,2) check (estimated_price >= 0 and estimated_price <> 'NaN'::numeric),
  agreed_price numeric(12,2) check (agreed_price >= 0 and agreed_price <> 'NaN'::numeric),
  scheduled_at timestamptz,
  completed_at timestamptz,
  assigned_to uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'SCHEDULED' or scheduled_at is not null),
  check (status <> 'COMPLETED' or completed_at is not null)
);
create index leads_customer_idx on public.leads(customer_id);
create index leads_assigned_idx on public.leads(assigned_to) where assigned_to is not null;
create index leads_status_idx on public.leads(status, priority, created_at);

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel ~ '^[A-Z][A-Z0-9_]*$'),
  integration_key text not null check (length(btrim(integration_key)) > 0),
  external_event_id text not null check (length(btrim(external_event_id)) > 0),
  status text not null default 'RECEIVED' check (status in ('RECEIVED', 'PROCESSED', 'FAILED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel, integration_key, external_event_id)
);
create index webhook_events_status_idx on public.webhook_events(status, created_at);

create function crm_private.current_staff_role()
returns text language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid();
$$;
revoke all on function crm_private.current_staff_role() from public;
grant execute on function crm_private.current_staff_role() to authenticated;
revoke all on function crm_private.touch_updated_at() from public;

do $$
declare table_name text;
begin
  foreach table_name in array array['profiles','customers','customer_channels','conversations','messages','leads','webhook_events']
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('alter table public.%I force row level security', table_name);
    execute format('revoke all on table public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on table public.%I to service_role', table_name);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function crm_private.touch_updated_at()', table_name);
  end loop;
  foreach table_name in array array['customers','customer_channels','conversations','messages','leads']
  loop
    execute format('grant select on public.%I to authenticated', table_name);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select crm_private.current_staff_role()) in (''ADMIN'', ''MANAGER''))', table_name);
  end loop;
end $$;

grant select on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select crm_private.current_staff_role()) = 'ADMIN');

commit;

