begin;
alter table public.webhook_events
  add column service_reply_status text check(service_reply_status in ('PENDING','SENT','FAILED')),
  add column service_external_message_id text;
create function public.reserve_telegram_service_reply(
  p_integration_key text,p_event_id text,p_user_id text,p_chat_id text,p_message_id text,p_kind text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  event public.webhook_events;
  fingerprint text;
begin
  if p_integration_key is null or length(btrim(p_integration_key)) not between 1 and 128
    or p_event_id is null or p_event_id !~ '^[0-9]{1,16}$'
    or p_user_id is null or p_user_id !~ '^[1-9][0-9]{0,15}$'
    or p_chat_id is distinct from p_user_id
    or p_message_id is null or p_message_id !~ '^[1-9][0-9]{0,15}$'
    or p_kind is null or p_kind not in ('START','UNSUPPORTED')
  then raise exception using errcode='22023', message='Invalid service event'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'telegram-service:'||p_integration_key||':'||p_event_id,0));
  fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(p_kind,p_user_id,p_chat_id,p_message_id)::text,'UTF8')),'hex');
  insert into public.webhook_events(channel,integration_key,external_event_id,payload_fingerprint,service_reply_status)
    values('TELEGRAM',p_integration_key,p_event_id,fingerprint,'PENDING')
    on conflict(channel,integration_key,external_event_id) do nothing returning * into event;
  if event.id is not null then
    return pg_catalog.jsonb_build_object('reservationId',event.id,'created',true,'deliveryStatus','PENDING');
  end if;
  select * into event from public.webhook_events
    where channel='TELEGRAM' and integration_key=p_integration_key and external_event_id=p_event_id;
  if event.payload_fingerprint is distinct from fingerprint or event.service_reply_status is null then
    raise exception using errcode='23505', message='Service event identity conflict';
  end if;
  return pg_catalog.jsonb_build_object('reservationId',event.id,'created',false,'deliveryStatus',event.service_reply_status);
end;
$$;
revoke all on function public.reserve_telegram_service_reply(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_telegram_service_reply(text,text,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
