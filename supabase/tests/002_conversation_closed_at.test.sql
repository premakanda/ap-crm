begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

select col_type_is('public','conversations','closed_at','timestamp with time zone','closed_at timestamptz');
select col_is_null('public','conversations','closed_at','closed_at optional while open');
select throws_ok($$update conversations set status='CLOSED'
 where id='40000000-0000-0000-0000-000000000001'$$,'23514',null,'CLOSED requires close date');
select throws_ok($$update conversations set closed_at=now()
 where id='40000000-0000-0000-0000-000000000001'$$,'23514',null,'OPEN rejects close date');
select lives_ok($$update conversations set status='CLOSED',closed_at=now()
 where id='40000000-0000-0000-0000-000000000001'$$,'closing assigns date atomically');
select ok((select closed_at is not null from conversations
 where id='40000000-0000-0000-0000-000000000001'),'closed date stored');
select throws_ok($$update conversations set status='OPEN'
 where id='40000000-0000-0000-0000-000000000001'$$,'23514',null,'reopen requires clearing date');
select lives_ok($$update conversations set status='OPEN',closed_at=null
 where id='40000000-0000-0000-0000-000000000001'$$,'reopen clears date in same statement');
select is((select closed_at from conversations
 where id='40000000-0000-0000-0000-000000000001'),null::timestamptz,'reopened date is null');
select throws_ok($$update conversations set status='WAITING_CUSTOMER',closed_at=now()
 where id='40000000-0000-0000-0000-000000000001'$$,'23514',null,'waiting conversation rejects close date');
select lives_ok($$update conversations set status='CLOSED',closed_at=now()
 where id='40000000-0000-0000-0000-000000000001'$$,'close again');
select lives_ok($$update conversations set status='WAITING_CUSTOMER',closed_at=null
 where id='40000000-0000-0000-0000-000000000001'$$,'reopen to waiting clears date');

select * from finish();
rollback;
