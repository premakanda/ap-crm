begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
set local search_path = public, extensions;
select no_plan();

select has_table('public', name, 'table ' || name)
from unnest(array['customers','customer_channels','conversations','messages','leads','profiles','webhook_events']) name;
select ok(c.relrowsecurity and c.relforcerowsecurity, c.relname || ' RLS enabled and forced')
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('customers','customer_channels','conversations','messages','leads','profiles','webhook_events');
select is((select count(*)::integer from customers),4,'four synthetic customers');
select is((select count(*)::integer from conversations),4,'four conversations');
select is((select count(*)::integer from messages),12,'twelve messages');
select is((select count(*)::integer from leads),5,'five leads');
select is((select count(*)::integer from profiles),2,'two staff profiles');
select is((select count(*)::integer from customer_channels),4,'four channel identities');
select col_type_is('public','customers','id','uuid','UUID identity');
select col_type_is('public','messages','created_at','timestamp with time zone','timestamptz');
select col_type_is('public','leads','agreed_price','numeric(12,2)','numeric cost');
select has_pk('public', name, name || ' primary key')
from unnest(array['customers','customer_channels','conversations','messages','leads','profiles','webhook_events']) name;
select is((select count(*)::integer from pg_trigger where tgname='touch_updated_at' and not tgisinternal),7,'updated_at trigger on all seven tables');

select throws_ok($$insert into customer_channels(customer_id,channel,integration_key,external_user_id)
 values ('20000000-0000-0000-0000-000000000001','TELEGRAM','synthetic-bot','synthetic-user-1')$$,
 '23505',null,'channel integration user uniqueness');
select lives_ok($$insert into customer_channels(customer_id,channel,integration_key,external_user_id)
 values ('20000000-0000-0000-0000-000000000001','TELEGRAM','another-bot','synthetic-user-1')$$,
 'same external user in another integration');
select throws_ok($$insert into conversations(customer_id,channel,integration_key,external_chat_id)
 values ('20000000-0000-0000-0000-000000000001','TELEGRAM','synthetic-bot','synthetic-chat-1')$$,
 '23505',null,'conversation scope uniqueness');
select lives_ok($$insert into conversations(customer_id,channel,integration_key,external_chat_id)
 values ('20000000-0000-0000-0000-000000000001','TELEGRAM','another-bot','synthetic-chat-1')$$,
 'chat identity in another integration');
select throws_ok($$insert into conversations(customer_id,channel,integration_key)
 values ('20000000-0000-0000-0000-000000000001','TELEGRAM','test')$$,
 '23514',null,'Telegram chat ID required');

select throws_ok($$insert into messages(conversation_id,channel,direction,author_type,content,external_message_id)
 values ('40000000-0000-0000-0000-000000000001','TELEGRAM','INBOUND','CUSTOMER','test','synthetic-message-1')$$,
 '23505',null,'external message unique per conversation');
select lives_ok($$insert into messages(conversation_id,channel,direction,author_type,content,external_message_id)
 values ('40000000-0000-0000-0000-000000000002','TELEGRAM','INBOUND','CUSTOMER','test','synthetic-message-1')$$,
 'external message may repeat in another conversation');
select throws_ok($$insert into messages(conversation_id,channel,direction,author_type,content)
 values ('40000000-0000-0000-0000-000000000001','TELEGRAM','INBOUND','CUSTOMER','test')$$,
 '23514',null,'incoming Telegram ID required');
select throws_ok($$insert into messages(conversation_id,channel,direction,author_type,content)
 values ('40000000-0000-0000-0000-000000000001','TELEGRAM','OUTBOUND','SYSTEM','test')$$,
 '23514',null,'outgoing delivery status required');
select throws_ok($$insert into messages(conversation_id,channel,direction,author_type,content,external_message_id)
 values ('40000000-0000-0000-0000-000000000001','OTHER','INBOUND','CUSTOMER','test','x')$$,
 '23503',null,'message channel matches conversation');
select lives_ok($$insert into messages(conversation_id,channel,direction,author_type,content,delivery_status)
 select '40000000-0000-0000-0000-000000000001','TELEGRAM','OUTBOUND','SYSTEM','test','PENDING' from generate_series(1,2)$$,
 'multiple pending messages with null external ID');

select lives_ok($$insert into webhook_events(channel,integration_key,external_event_id)
 values ('TELEGRAM','bot-a','1')$$,'server records webhook');
select throws_ok($$insert into webhook_events(channel,integration_key,external_event_id)
 values ('TELEGRAM','bot-a','1')$$,'23505',null,'webhook unique per integration');
select lives_ok($$insert into webhook_events(channel,integration_key,external_event_id)
 values ('TELEGRAM','bot-b','1')$$,'webhook identity across integrations');
select throws_ok($$insert into customer_channels(customer_id,channel,integration_key,external_user_id)
 values ('ffffffff-ffff-ffff-ffff-ffffffffffff','TELEGRAM','test','test')$$,'23503',null,'customer FK enforced');
select throws_ok($$delete from customers where id='20000000-0000-0000-0000-000000000001'$$,
 '23503',null,'customer delete preserves history');
select throws_ok($$delete from conversations where id='40000000-0000-0000-0000-000000000001'$$,
 '23503',null,'conversation delete preserves messages');
select throws_ok($$delete from profiles where id='10000000-0000-0000-0000-000000000001'$$,
 '23503',null,'profile deletion preserves message authors');
select throws_ok($$delete from auth.users where id='10000000-0000-0000-0000-000000000001'$$,
 '23503',null,'auth user delete blocked while profile exists');
select throws_ok($$insert into profiles(id,role) values('ffffffff-ffff-ffff-ffff-ffffffffffff','ADMIN')$$,
 '23503',null,'profile requires Auth user');
select throws_ok($$update leads set estimated_price=-1$$,'23514',null,'negative prices rejected');
select throws_ok($$update leads set assigned_to='ffffffff-ffff-ffff-ffff-ffffffffffff'$$,'23503',null,'assigned employee FK');
select throws_ok($$update leads set agreed_price='NaN'::numeric$$,'23514',null,'NaN prices rejected');
select throws_ok($$update conversations set channel='telegram'$$,'23514',null,'channel tokens canonical uppercase');
select throws_ok($$update leads set status='SCHEDULED',scheduled_at=null$$,'23514',null,'scheduled requires date');
select throws_ok($$update leads set status='COMPLETED',completed_at=null$$,'23514',null,'completed requires date');
select throws_ok($$update leads set priority='INVALID'$$,'23514',null,'priority checked');
select throws_ok($$update leads set service_category='INVALID'$$,'23514',null,'category checked');
select throws_ok($$update profiles set role='SUPERUSER'$$,'23514',null,'staff role checked');
select throws_ok($$update messages set content=' ' $$,'23514',null,'empty message rejected');
select throws_ok($$update leads set description=null$$,'23502',null,'required description');

create temp table original_time as select id,created_at,updated_at from customers;
select pg_sleep(0.01);
update customers set name=name,created_at='2000-01-01',updated_at='2000-01-01';
select ok((select bool_and(c.updated_at>o.updated_at and c.created_at=o.created_at)
 from customers c join original_time o using(id)),'timestamps enforced on update');

savepoint atomic_change;
insert into customers(id,name) values('99999999-0000-0000-0000-000000000001','rollback');
insert into leads(customer_id,source,description) values('99999999-0000-0000-0000-000000000001','TEST','rollback');
rollback to atomic_change;
select is((select count(*)::integer from customers where name='rollback'),0,'transaction rollback removes customer');
select is((select count(*)::integer from leads where description='rollback'),0,'transaction rollback removes dependent lead');

insert into auth.users(id,email) values('10000000-0000-0000-0000-000000000099','unprofiled@sprint02.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
select is(current_user::text,'authenticated','ADMIN test uses real authenticated role');
select ok((select not rolsuper and not rolbypassrls from pg_roles where rolname=current_user),'authenticated cannot bypass RLS');
select is((select count(*)::integer from profiles),2,'ADMIN reads all profiles');
select is((select count(*)::integer from customers),4,'ADMIN reads customers');
select ok((select count(*)>0 from messages),'ADMIN reads messages');
select ok((select count(*)>0 from leads),'ADMIN reads leads');
select throws_ok('select * from webhook_events','42501',null,'ADMIN browser cannot read webhook events');
select throws_ok('insert into customers default values','42501',null,'ADMIN browser cannot insert');
select throws_ok('delete from customers','42501',null,'ADMIN browser cannot delete');
select throws_ok($$update profiles set role='ADMIN'$$,'42501',null,'ADMIN browser cannot change roles');
select ok(not pg_has_role(current_user,'service_role','MEMBER'),'authenticated is not a service_role member');

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
select is((select count(*)::integer from profiles),1,'MANAGER reads own profile only');
select is((select role from profiles),'MANAGER','own profile is manager');
select is((select count(*)::integer from customers),4,'MANAGER reads all customers');
select ok((select count(*)>0 from customer_channels),'MANAGER reads channel identities');
select ok((select count(*)>0 from conversations),'MANAGER reads conversations');
select ok((select count(*)>0 from messages),'MANAGER reads messages');
select ok((select count(*)>0 from leads),'MANAGER reads leads');
select throws_ok($$update profiles set role='ADMIN' where id=auth.uid()$$,'42501',null,'MANAGER cannot promote self');
select throws_ok('insert into profiles(id,role) values(auth.uid(),''ADMIN'')','42501',null,'cannot insert elevated profile');
select throws_ok('select * from webhook_events','42501',null,'MANAGER cannot read webhooks');
select throws_ok('update leads set status=''COMPLETED''','42501',null,'browser writes blocked');
set local row_security=off;
select throws_ok('select * from customers','42501',null,'row_security off cannot bypass policies');
set local row_security=on;
select set_config('request.jwt.claims','{"app_metadata":{"role":"ADMIN"},"role":"authenticated","sub":"10000000-0000-0000-0000-000000000002"}',true);
select is((select count(*)::integer from profiles),1,'JWT role metadata cannot override database profile');

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000099',true);
select is((select count(*)::integer from customers),0,'unprofiled user reads no customers');
select is((select count(*)::integer from profiles),0,'unprofiled user reads no profiles');
select is((select count(*)::integer from conversations),0,'unprofiled user reads no conversations');
select is((select count(*)::integer from messages),0,'unprofiled user reads no messages');
select is((select count(*)::integer from leads),0,'unprofiled user reads no leads');
select is((select count(*)::integer from customer_channels),0,'unprofiled user reads no channel identities');
select throws_ok('insert into profiles(id,role) values(auth.uid(),''ADMIN'')','42501',null,'unprofiled user cannot bootstrap ADMIN');
reset role;

-- Verify RLS still prevents escalation if an UPDATE privilege is accidentally granted.
select ok(not has_table_privilege('authenticated','public.' || name,'INSERT')
      and not has_table_privilege('authenticated','public.' || name,'UPDATE')
      and not has_table_privilege('authenticated','public.' || name,'DELETE'),
      name || ' has no browser write grants')
from unnest(array['customers','customer_channels','conversations','messages','leads','profiles','webhook_events']) name;
grant update on profiles to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
update profiles set role='ADMIN' where id=auth.uid();
select is((select role from profiles),'MANAGER','RLS blocks promotion even with UPDATE grant');
reset role;

set local role anon;
select is(current_user::text,'anon','anonymous test uses actual anon role');
select ok((select not rolsuper and not rolbypassrls from pg_roles where rolname=current_user),'anon cannot bypass RLS');
select throws_ok('select * from ' || quote_ident(name),'42501',null,'anonymous denied ' || name)
from unnest(array['customer_channels','conversations','messages','leads']) name;
select throws_ok('select * from customers','42501',null,'anonymous read denied');
select throws_ok('select * from profiles','42501',null,'anonymous profile read denied');
select throws_ok('select * from webhook_events','42501',null,'anonymous webhook read denied');
select throws_ok('insert into customers default values','42501',null,'anonymous writes denied');
reset role;

set local role service_role;
select is(current_user::text,'service_role','server test uses actual service role');
select lives_ok($$insert into webhook_events(channel,integration_key,external_event_id)
 values('TEST','trusted-server','event')$$,'trusted server writes webhook');
select ok((select count(*)>0 from webhook_events),'trusted server reads webhook');
reset role;

select * from finish();
rollback;


