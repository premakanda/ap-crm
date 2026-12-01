begin;
alter table public.leads add column conversation_id uuid references public.conversations(id) on delete restrict;
create index leads_conversation_idx on public.leads(conversation_id) where conversation_id is not null;
alter table public.webhook_events add column crm_lead_id uuid references public.leads(id) on delete restrict;

create table public.web_chat_sessions (
  id uuid primary key,
  integration_key text not null check (integration_key ~ '^[A-Za-z0-9_-]{1,64}$'),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  conversation_id uuid not null unique references public.conversations(id) on delete restrict,
  expires_at timestamptz not null,
  revision integer not null default 0 check (revision >= 0),
  busy_id uuid,
  busy_until timestamptz,
  lead_id uuid unique references public.leads(id) on delete restrict,
  created_at timestamptz not null default now()
);
create table public.web_chat_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.web_chat_sessions(id) on delete restrict,
  request_key uuid not null,
  kind text not null check (kind in ('MESSAGE','DRAFT','CONFIRM')),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  revision integer not null,
  response jsonb,
  created_at timestamptz not null default now(),
  unique(session_id,request_key)
);
do $$ declare t text; begin
  foreach t in array array['web_chat_sessions','web_chat_requests'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('alter table public.%I force row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;

create function public.open_web_chat(p_id uuid,p_hash text,p_integration text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e timestamptz := now()+interval '24 hours';
begin
  insert into public.customers(id) values(c);
  insert into public.conversations(id,customer_id,channel,integration_key,external_chat_id)
    values(d,c,'WEBSITE',p_integration,p_id::text);
  insert into public.web_chat_sessions(id,token_hash,integration_key,conversation_id,expires_at)
    values(p_id,p_hash,p_integration,d,e);
  return jsonb_build_object('sessionId',p_id,'expiresAt',e);
end $$;

create function public.reserve_web_chat(p_session uuid,p_hash text,p_integration text,p_key uuid,
  p_kind text,p_fingerprint text,p_content text,p_attempt uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.web_chat_sessions; r public.web_chat_requests;
begin
  select * into s from public.web_chat_sessions where id=p_session and token_hash=p_hash
    and integration_key=p_integration and expires_at>now() for update;
  if not found then raise exception using errcode='28000',message='Session unavailable'; end if;
  select * into r from public.web_chat_requests where session_id=s.id and request_key=p_key;
  if found then
    if r.kind<>p_kind or r.fingerprint<>p_fingerprint then
      raise exception using errcode='23505',message='Request identity conflict';
    end if;
    if r.response is not null then return jsonb_build_object('cached',r.response); end if;
  end if;
  if s.busy_id is not null and s.busy_until>now() then
    raise exception using errcode='23505',message='Conversation busy';
  end if;
  -- A stale request may only be resumed before another turn advances its revision.
  if r.id is not null and r.revision<>s.revision then
    raise exception using errcode='23505',message='Request superseded';
  end if;
  if r.id is null then
    if p_kind='MESSAGE' then
      if p_content is null or length(btrim(p_content)) not between 1 and 1600 then
        raise exception using errcode='22023',message='Invalid message'; end if;
      if s.revision>=100 then raise exception using errcode='23505',message='Session message limit'; end if;
      s.revision:=s.revision+1;
    end if;
    insert into public.web_chat_requests(session_id,request_key,kind,fingerprint,revision)
      values(s.id,p_key,p_kind,p_fingerprint,s.revision) returning * into r;
    if p_kind='MESSAGE' then
      insert into public.messages(conversation_id,channel,direction,author_type,content,external_message_id)
        values(s.conversation_id,'WEBSITE','INBOUND','CUSTOMER',p_content,'web-in:'||r.id::text);
    end if;
  end if;
  update public.web_chat_sessions set busy_id=p_attempt,busy_until=now()+interval '60 seconds',revision=s.revision where id=s.id;
  return jsonb_build_object('operationId',r.id,'revision',s.revision,'conversationId',s.conversation_id,
    'customerId',(select customer_id from public.conversations where id=s.conversation_id));
end $$;

create function public.finish_web_chat(p_session uuid,p_operation uuid,p_attempt uuid,p_response jsonb,
  p_reply text default null,p_lead jsonb default null,p_draft uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.web_chat_sessions; r public.web_chat_requests; d public.web_chat_requests; v_lead uuid;
begin
  select * into s from public.web_chat_sessions where id=p_session and busy_id=p_attempt for update;
  if not found then raise exception using errcode='23505',message='Request lease lost'; end if;
  select * into r from public.web_chat_requests where id=p_operation and session_id=s.id;
  if not found or r.response is not null or r.revision<>s.revision then
    raise exception using errcode='23505',message='Request state conflict'; end if;
  if r.kind='CONFIRM' then
    select * into d from public.web_chat_requests where id=p_draft and session_id=s.id and kind='DRAFT'
      and response is not null and revision=s.revision;
    if not found or p_lead is null or s.lead_id is not null then
      raise exception using errcode='23505',message='Draft unavailable'; end if;
    if p_lead->>'description' is distinct from d.response->'draft'->>'description' then
      raise exception using errcode='22023',message='Draft changed'; end if;
    v_lead:=(p_lead->>'id')::uuid;
    update public.customers set name=p_lead->>'name',phone=p_lead->>'phone'
      where id=(select customer_id from public.conversations where id=s.conversation_id);
    insert into public.leads(id,customer_id,conversation_id,source,description,status,priority,service_category)
      select v_lead,customer_id,s.conversation_id,'WEBSITE',p_lead->>'description','NEW',
        p_lead->>'priority',p_lead->>'category' from public.conversations where id=s.conversation_id;
    update public.web_chat_sessions set lead_id=v_lead where id=s.id;
    insert into public.messages(conversation_id,channel,direction,author_type,content,external_message_id)
      values(s.conversation_id,'WEBSITE','INBOUND','CUSTOMER','Подтверждаю создание заявки по согласованному описанию.','web-confirm:'||r.id::text);
  end if;
  if r.kind='MESSAGE' or r.kind='CONFIRM' then
    if p_reply is null or length(btrim(p_reply)) not between 1 and 4000 then
      raise exception using errcode='22023',message='Invalid reply'; end if;
    insert into public.messages(conversation_id,channel,direction,author_type,content,external_message_id,delivery_status)
      values(s.conversation_id,'WEBSITE','OUTBOUND','SYSTEM',p_reply,'web-out:'||r.id::text,'SENT');
  end if;
  update public.web_chat_requests set response=p_response where id=r.id;
  update public.web_chat_sessions set busy_id=null,busy_until=null where id=s.id;
  return p_response;
end $$;

create function public.release_web_chat(p_session uuid,p_attempt uuid)
returns void language sql security invoker set search_path='' as $$
  update public.web_chat_sessions set busy_id=null,busy_until=null where id=p_session and busy_id=p_attempt;
$$;

create function crm_private.register_lead_notification() returns trigger
language plpgsql security definer set search_path='' as $$ begin
  insert into public.webhook_events(channel,integration_key,external_event_id,crm_lead_id)
    values('LEAD_NOTIFICATION','crm-leads',new.id::text,new.id);
  return new;
end $$;
revoke all on function crm_private.register_lead_notification() from public,anon,authenticated;
create trigger register_lead_notification after insert on public.leads
  for each row execute function crm_private.register_lead_notification();
create function public.claim_lead_notification(p_lead uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare claimed uuid; begin
  update public.webhook_events set status='PROCESSED',service_reply_status='PENDING'
    where channel='LEAD_NOTIFICATION' and integration_key='crm-leads' and crm_lead_id=p_lead
      and service_reply_status is null returning id into claimed;
  return claimed is not null;
end $$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('open_web_chat','reserve_web_chat','finish_web_chat','release_web_chat','claim_lead_notification')
  loop execute format('revoke all on function %s from public,anon,authenticated',f);
    execute format('grant execute on function %s to service_role',f); end loop;
end $$;
create or replace function public.submit_website_lead(
  p_integration_key text, p_request_id uuid, p_customer_id uuid, p_lead_id uuid,
  p_name text, p_phone text, p_comment text, p_service text default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_event uuid;
  v_fingerprint text;
  v_existing text;
begin
  if p_integration_key is null or p_integration_key !~ '^[A-Za-z0-9_-]{1,64}$'
    or p_request_id is null or p_customer_id is null or p_lead_id is null
    or p_name is null or length(p_name) not between 1 and 120 or length(btrim(p_name)) = 0
    or p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$'
    or p_comment is null or length(p_comment) not between 1 and 2000 or length(btrim(p_comment)) = 0
    or (p_service is not null and p_service not in ('HEATING','WATER_SUPPLY','SEWERAGE','PLUMBING_FIXTURES','OTHER','UNKNOWN'))
  then raise exception using errcode='22023', message='Invalid website input'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'website:' || p_integration_key || ':' || p_request_id::text,0));
  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(p_name,p_phone,p_comment)::text,'UTF8')),'hex');
  insert into public.webhook_events(channel,integration_key,external_event_id,payload_fingerprint)
    values('WEBSITE',p_integration_key,p_request_id::text,v_fingerprint)
    on conflict(channel,integration_key,external_event_id) do nothing returning id into v_event;
  if v_event is null then
    select payload_fingerprint into v_existing from public.webhook_events
      where channel='WEBSITE' and integration_key=p_integration_key and external_event_id=p_request_id::text;
    if v_existing is distinct from v_fingerprint then
      raise exception using errcode='23505', message='Request identity conflict';
    end if;
    return true;
  end if;
  -- Every distinct request creates a customer; never infer identity from name/phone.
  insert into public.customers(id,name,phone) values(p_customer_id,p_name,p_phone);
  insert into public.leads(id,customer_id,source,description,status,priority,service_category)
    values(p_lead_id,p_customer_id,'WEBSITE',p_comment,'NEW','NORMAL',p_service);
  update public.webhook_events set status='PROCESSED',crm_lead_id=p_lead_id where id=v_event;
  return true;
end;
$$;

notify pgrst,'reload schema';
commit;
