begin;

alter table public.conversations add column closed_at timestamptz;

-- Historical close time is unavailable. Preserve the last known update time.
update public.conversations
set closed_at = updated_at
where status = 'CLOSED';

alter table public.conversations
add constraint conversations_closed_at_status_check
check ((status = 'CLOSED') = (closed_at is not null));

comment on column public.conversations.closed_at is
  'Required only for CLOSED. Reopening must set status and closed_at = NULL in the same update.';

commit;
