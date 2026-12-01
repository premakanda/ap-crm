-- Category is derived metadata; classifier availability must not change request identity.
begin;
-- Reuse the existing server-only event ledger. No public read/write grants are added.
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
  update public.webhook_events set status='PROCESSED' where id=v_event;
  return true;
end;
$$;
revoke all on function public.submit_website_lead(text,uuid,uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.submit_website_lead(text,uuid,uuid,uuid,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;

