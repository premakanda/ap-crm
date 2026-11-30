begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
grant usage on schema extensions to anon,authenticated,service_role;

select has_function('public','receive_telegram_text',array['text','text','text','text','text','text']);
select has_function('public','reserve_telegram_reply',array['uuid','uuid','uuid','text','text']);
select ok(not has_function_privilege('anon','public.receive_telegram_text(text,text,text,text,text,text)','execute'),'anon cannot call incoming RPC');
select ok(not has_function_privilege('authenticated','public.receive_telegram_text(text,text,text,text,text,text)','execute'),'authenticated cannot forge webhook RPC');
select ok(not has_function_privilege('authenticated','public.reserve_telegram_reply(uuid,uuid,uuid,text,text)','execute'),'authenticated cannot reserve staff replies directly');
select ok(has_function_privilege('service_role','public.receive_telegram_text(text,text,text,text,text,text)','execute'),'service can receive');
select ok(has_function_privilege('service_role','public.reserve_telegram_reply(uuid,uuid,uuid,text,text)','execute'),'service can reserve');
select ok((select not prosecdef from pg_proc where oid='public.receive_telegram_text(text,text,text,text,text,text)'::regprocedure),'incoming uses invoker rights');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid='public.receive_telegram_text(text,text,text,text,text,text)'::regprocedure),'empty search_path');

set local role anon;
select throws_ok($$select public.receive_telegram_text('tap-s04','1','7001','7001','1','Synthetic')$$,'42501',null,'actual anon denied');
reset role;
set local role authenticated;
select throws_ok($$select public.receive_telegram_text('tap-s04','1','7001','7001','1','Synthetic')$$,'42501',null,'actual authenticated denied');
select throws_ok($$select public.reserve_telegram_reply(gen_random_uuid(),'10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','Synthetic','synthetic-bot')$$,'42501',null,'actual authenticated cannot spoof privileged reserve');
reset role;

set local role service_role;
select lives_ok($$select public.receive_telegram_text('tap-s04','1','7001','7001','1','  Synthetic text  ')$$,'atomic receive');
select is((select count(*) from customer_channels where integration_key='tap-s04'),1::bigint,'one channel');
select is((select count(*) from conversations where integration_key='tap-s04'),1::bigint,'one conversation');
select is((select status from webhook_events where integration_key='tap-s04'),'PROCESSED','event processed');
select ok((public.receive_telegram_text('tap-s04','1','7001','7001','1','  Synthetic text  ')->>'duplicate')::boolean,'duplicate update');
select is((select count(*) from messages where conversation_id in(select id from conversations where integration_key='tap-s04')),1::bigint,'one message');
select throws_ok($$select public.receive_telegram_text('tap-s04','1','7001','7001','1','Changed')$$,'23505',null,'same update changed payload rejected');
update conversations set status='CLOSED',closed_at=now() where integration_key='tap-s04';
select lives_ok($$select public.receive_telegram_text('tap-s04','2','7001','7001','1','  Synthetic text  ')$$,'same message new event is safe');
select is((select status from conversations where integration_key='tap-s04'),'CLOSED','old message does not reopen closed conversation');
select lives_ok($$select public.receive_telegram_text('tap-s04','3','7001','7001','2','New text')$$,'new message reopens');
select is((select status from conversations where integration_key='tap-s04'),'OPEN','open after new message');
select ok((select closed_at is null from conversations where integration_key='tap-s04'),'closed_at cleared');
select is((select content from messages where conversation_id in(select id from conversations where integration_key='tap-s04') and external_message_id='1'),'  Synthetic text  ','whitespace preserved');

select throws_ok($$select public.reserve_telegram_reply('81000000-0000-0000-0000-000000000001',gen_random_uuid(),(select id from conversations where integration_key='tap-s04'),'Synthetic','tap-s04')$$,'42501',null,'profile required even in trusted RPC');
select lives_ok($$select public.reserve_telegram_reply('81000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',(select id from conversations where integration_key='tap-s04'),'Synthetic reply','tap-s04')$$,'staff reserves reply');
select is((select delivery_status from messages where id='81000000-0000-0000-0000-000000000001'),'PENDING','pending before dispatch');
select ok(not (public.reserve_telegram_reply('81000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',(select id from conversations where integration_key='tap-s04'),'Synthetic reply','tap-s04')->>'created')::boolean,'repeat does not acquire dispatch');
select throws_ok($$select public.reserve_telegram_reply('81000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',(select id from conversations where integration_key='tap-s04'),'Changed','tap-s04')$$,'23505',null,'request ID payload conflict');
reset role;

-- Force a failure at the final message insert after event/customer/channel/conversation writes.
create function pg_temp.reject_synthetic_message() returns trigger language plpgsql as $$
begin
  if new.content='synthetic-force-rollback' then raise exception using errcode='23514',message='Synthetic failure'; end if;
  return new;
end;
$$;
create trigger test_telegram_rollback before insert on public.messages for each row execute function pg_temp.reject_synthetic_message();
create temporary table before_rollback as select count(*) n from customers;
set local role service_role;
select throws_ok($$select public.receive_telegram_text('tap-s04-rollback','1','7002','7002','1','synthetic-force-rollback')$$,'23514',null,'failure at final insert');
reset role;
select is((select count(*) from customers),(select n from before_rollback),'customer creation rolled back');
select is((select count(*) from customer_channels where integration_key='tap-s04-rollback'),0::bigint,'channel rolled back');
select is((select count(*) from conversations where integration_key='tap-s04-rollback'),0::bigint,'conversation rolled back');
select is((select count(*) from webhook_events where integration_key='tap-s04-rollback'),0::bigint,'event rolled back');
select * from finish();
rollback;
