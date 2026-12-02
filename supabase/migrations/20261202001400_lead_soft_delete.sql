-- Staff writes still go through authenticated server use cases; no client write grants.
alter table public.leads add column deleted_at timestamptz;
comment on column public.leads.deleted_at is 'Soft deletion; customers, conversations and messages are retained.';

-- Retain the existing staff-only read boundary and hide archived records.
alter policy staff_read on public.leads to authenticated
  using (deleted_at is null and (select crm_private.current_staff_role()) in ('ADMIN', 'MANAGER'));
