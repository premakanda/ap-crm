-- Extend the existing atomic Chat-to-Lead commit for server-validated callback consent in a message.
begin;
create or replace function public.finish_web_chat(p_session uuid,p_operation uuid,p_attempt uuid,p_response jsonb,
  p_reply text default null,p_lead jsonb default null,p_draft uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.web_chat_sessions; r public.web_chat_requests; d public.web_chat_requests; v_lead uuid; v_description text;
begin
  select * into s from public.web_chat_sessions where id=p_session and busy_id=p_attempt for update;
  if not found then raise exception using errcode='23505',message='Request lease lost'; end if;
  select * into r from public.web_chat_requests where id=p_operation and session_id=s.id;
  if not found or r.response is not null or r.revision<>s.revision then
    raise exception using errcode='23505',message='Request state conflict'; end if;
  if r.kind='CONFIRM' or (r.kind='MESSAGE' and p_lead is not null) then
    if r.kind='MESSAGE' then
      if p_lead->'confirmed' is distinct from 'true'::jsonb or s.lead_id is not null then
        raise exception using errcode='23505',message='Callback confirmation unavailable'; end if;
    else
    select * into d from public.web_chat_requests where id=p_draft and session_id=s.id and kind='DRAFT'
      and response is not null and revision=s.revision;
    if not found or p_lead is null or s.lead_id is not null then
      raise exception using errcode='23505',message='Draft unavailable'; end if;
    end if;
    v_description := p_lead->>'description';
    if jsonb_typeof(p_lead->'description') is distinct from 'string' or v_description is null
      or length(v_description) not between 1 and 2000 or length(btrim(v_description))=0
      or v_description<>btrim(v_description) or v_description ~ '[[:cntrl:]]' then
      raise exception using errcode='22023',message='Invalid final description'; end if;
    v_lead:=(p_lead->>'id')::uuid;
    update public.customers set name=p_lead->>'name',phone=p_lead->>'phone'
      where id=(select customer_id from public.conversations where id=s.conversation_id);
    insert into public.leads(id,customer_id,conversation_id,source,description,status,priority,service_category)
      select v_lead,customer_id,s.conversation_id,'WEBSITE',p_lead->>'description','NEW',
        p_lead->>'priority',p_lead->>'category' from public.conversations where id=s.conversation_id;
    update public.web_chat_sessions set lead_id=v_lead where id=s.id;
    insert into public.messages(conversation_id,channel,direction,author_type,content,external_message_id)
      values(s.conversation_id,'WEBSITE','INBOUND','CUSTOMER','Подтверждаю заявку: '||v_description,'web-confirm:'||r.id::text);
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
-- CREATE OR REPLACE preserves the existing service-only execute grants.
notify pgrst,'reload schema';
commit;
