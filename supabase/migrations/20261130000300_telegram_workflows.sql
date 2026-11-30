begin;

alter table public.webhook_events add column payload_fingerprint text
  check (payload_fingerprint is null or payload_fingerprint ~ '^[0-9a-f]{64}$');

-- INVOKER: only the trusted service_role can call these functions or write tables.
create function public.receive_telegram_text(
  p_integration_key text, p_event_id text, p_user_id text, p_chat_id text,
  p_message_id text, p_content text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_event uuid;
  v_customer uuid;
  v_conversation public.conversations;
  v_message public.messages;
  v_fingerprint text;
  v_existing_fingerprint text;
begin
  if p_integration_key is null or length(btrim(p_integration_key)) not between 1 and 128
    or p_event_id is null or p_event_id !~ '^[0-9]{1,16}$'
    or p_user_id is null or p_user_id !~ '^[1-9][0-9]{0,15}$'
    or p_chat_id is distinct from p_user_id
    or p_message_id is null or p_message_id !~ '^[1-9][0-9]{0,15}$'
    or p_content is null or length(p_content) not between 1 and 4096 or length(btrim(p_content)) = 0
  then raise exception using errcode = '22023', message = 'Invalid incoming message'; end if;

  -- Private chat IDs equal the sender ID. Serialize that identity within one integration.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'telegram-inbound:' || p_integration_key || ':' || p_user_id, 0));
  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(p_user_id,p_chat_id,p_message_id,p_content)::text,'UTF8')), 'hex');
  insert into public.webhook_events(channel,integration_key,external_event_id,payload_fingerprint)
    values ('TELEGRAM',p_integration_key,p_event_id,v_fingerprint)
    on conflict (channel,integration_key,external_event_id) do nothing returning id into v_event;
  if v_event is null then
    select payload_fingerprint into v_existing_fingerprint from public.webhook_events
      where channel='TELEGRAM' and integration_key=p_integration_key and external_event_id=p_event_id;
    if v_existing_fingerprint is distinct from v_fingerprint then
      raise exception using errcode='23505', message='Event identity conflict';
    end if;
    return jsonb_build_object('duplicate',true);
  end if;

  select customer_id into v_customer from public.customer_channels
    where channel='TELEGRAM' and integration_key=p_integration_key and external_user_id=p_user_id;
  if v_customer is null then
    insert into public.customers default values returning id into v_customer;
    insert into public.customer_channels(customer_id,channel,integration_key,external_user_id)
      values(v_customer,'TELEGRAM',p_integration_key,p_user_id);
  end if;
  select * into v_conversation from public.conversations
    where channel='TELEGRAM' and integration_key=p_integration_key and external_chat_id=p_chat_id
    for update;
  if v_conversation.id is null then
    insert into public.conversations(customer_id,channel,integration_key,external_chat_id)
      values(v_customer,'TELEGRAM',p_integration_key,p_chat_id) returning * into v_conversation;
  elsif v_conversation.customer_id <> v_customer then
    raise exception using errcode='23505', message='Conversation identity conflict';
  end if;

  select * into v_message from public.messages
    where conversation_id=v_conversation.id and external_message_id=p_message_id;
  if v_message.id is not null then
    if v_message.direction <> 'INBOUND' or v_message.content <> p_content then
      raise exception using errcode='23505', message='Message identity conflict';
    end if;
  else
    update public.conversations set status='OPEN',closed_at=null
      where id=v_conversation.id and status <> 'OPEN';
    insert into public.messages(conversation_id,channel,direction,author_type,content,external_message_id)
      values(v_conversation.id,'TELEGRAM','INBOUND','CUSTOMER',p_content,p_message_id)
      returning * into v_message;
  end if;
  update public.webhook_events set status='PROCESSED' where id=v_event;
  return jsonb_build_object('duplicate',false,'customerId',v_customer,
    'conversationId',v_conversation.id,'messageId',v_message.id);
end;
$$;

create function public.reserve_telegram_reply(
  p_request_id uuid, p_actor_id uuid, p_conversation_id uuid, p_content text, p_integration_key text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_message public.messages;
  v_conversation public.conversations;
  v_created boolean := false;
begin
  if p_request_id is null or p_content is null or length(p_content) not between 1 and 4096
    or length(btrim(p_content))=0 then
    raise exception using errcode='22023',message='Invalid outgoing message';
  end if;
  if not exists(select 1 from public.profiles where id=p_actor_id and role in ('ADMIN','MANAGER')) then
    raise exception using errcode='42501',message='Staff access is required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('telegram-outbound:'||p_request_id::text,0));
  select * into v_conversation from public.conversations where id=p_conversation_id for update;
  if v_conversation.id is null then
    raise exception using errcode='P0002',message='Conversation not found';
  end if;
  if v_conversation.channel <> 'TELEGRAM' or v_conversation.integration_key is distinct from p_integration_key
    or v_conversation.external_chat_id !~ '^[1-9][0-9]{0,15}$' then
    raise exception using errcode='22023',message='Unsupported conversation';
  end if;
  select * into v_message from public.messages where id=p_request_id;
  if v_message.id is not null then
    if v_message.conversation_id <> p_conversation_id or v_message.author_profile_id is distinct from p_actor_id
      or v_message.content <> p_content or v_message.direction <> 'OUTBOUND' then
      raise exception using errcode='23505',message='Request identity conflict';
    end if;
  else
    if v_conversation.status='CLOSED' then
      raise exception using errcode='23505',message='Conversation is closed';
    end if;
    insert into public.messages(id,conversation_id,channel,direction,author_type,author_profile_id,content,delivery_status)
      values(p_request_id,p_conversation_id,'TELEGRAM','OUTBOUND','STAFF',p_actor_id,p_content,'PENDING')
      returning * into v_message;
    v_created := true;
  end if;
  return jsonb_build_object('created',v_created,'messageId',v_message.id,
    'chatId',v_conversation.external_chat_id,'deliveryStatus',v_message.delivery_status,
    'externalMessageId',v_message.external_message_id);
end;
$$;

revoke all on function public.receive_telegram_text(text,text,text,text,text,text) from public,anon,authenticated;
revoke all on function public.reserve_telegram_reply(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.receive_telegram_text(text,text,text,text,text,text) to service_role;
grant execute on function public.reserve_telegram_reply(uuid,uuid,uuid,text,text) to service_role;
commit;
