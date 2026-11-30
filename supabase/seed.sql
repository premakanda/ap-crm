begin;
-- Synthetic identities have no password. They cannot be used for password login.
insert into auth.users (id, aud, role, email, created_at, updated_at) values
 ('10000000-0000-0000-0000-000000000001','authenticated','authenticated','admin@sprint02.invalid',now(),now()),
 ('10000000-0000-0000-0000-000000000002','authenticated','authenticated','manager@sprint02.invalid',now(),now())
on conflict (id) do nothing;
insert into public.profiles (id,role,display_name) values
 ('10000000-0000-0000-0000-000000000001','ADMIN','Synthetic Admin'),
 ('10000000-0000-0000-0000-000000000002','MANAGER','Synthetic Manager')
on conflict (id) do nothing;

insert into public.customers (id,name)
select ('20000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'Synthetic Customer ' || n
from generate_series(1,4) n on conflict (id) do nothing;

insert into public.customer_channels (id,customer_id,channel,integration_key,external_user_id)
select ('30000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
       ('20000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
       'TELEGRAM','synthetic-bot','synthetic-user-' || n
from generate_series(1,4) n on conflict (id) do nothing;

insert into public.conversations (id,customer_id,channel,integration_key,external_chat_id)
select ('40000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
       ('20000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
       'TELEGRAM','synthetic-bot','synthetic-chat-' || n
from generate_series(1,4) n on conflict (id) do nothing;

insert into public.messages (id,conversation_id,channel,direction,author_type,content,
                            external_message_id,delivery_status,author_profile_id)
select ('50000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
       ('40000000-0000-0000-0000-' || lpad(((n-1)/3+1)::text,12,'0'))::uuid,
       'TELEGRAM', case when n%3=0 then 'OUTBOUND' else 'INBOUND' end,
       case when n%3=0 then 'STAFF' else 'CUSTOMER' end,
       'Synthetic message ' || n, 'synthetic-message-' || n,
       case when n%3=0 then 'SENT' else null end,
       case when n%3=0 then '10000000-0000-0000-0000-000000000001'::uuid else null end
from generate_series(1,12) n on conflict (id) do nothing;

insert into public.leads (id,customer_id,source,description,status,scheduled_at,completed_at,
                          service_category,estimated_price,assigned_to)
select ('60000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
       ('20000000-0000-0000-0000-' || lpad(((n-1)%4+1)::text,12,'0'))::uuid,
       'TELEGRAM','Synthetic service request ' || n,
       (array['NEW','QUALIFICATION','NEGOTIATION','SCHEDULED','COMPLETED'])[n],
       case when n>=4 then '2026-12-10 10:00:00+00'::timestamptz else null end,
       case when n=5 then '2026-12-10 12:00:00+00'::timestamptz else null end,
       'HEATING',100.00+n,'10000000-0000-0000-0000-000000000002'::uuid
from generate_series(1,5) n on conflict (id) do nothing;
commit;
