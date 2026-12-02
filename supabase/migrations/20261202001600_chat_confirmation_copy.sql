-- Real consent is retained in the request/message; do not echo the lead description into chat.
begin;
do $migration$
declare definition text; previous text;
begin
  previous := pg_get_functiondef('public.finish_web_chat(uuid,uuid,uuid,jsonb,text,jsonb,uuid)'::regprocedure);
  definition := replace(previous,
    E'    insert into public.messages(conversation_id,channel,direction,author_type,content,external_message_id)\n      values(s.conversation_id,\'WEBSITE\',\'INBOUND\',\'CUSTOMER\',\'Подтверждаю заявку: \'||v_description,\'web-confirm:\'||r.id::text);',
    '');
  if definition = previous then
    raise exception 'Expected confirmation fragment missing';
  end if;
  execute definition;
end $migration$;
notify pgrst, 'reload schema';
commit;
