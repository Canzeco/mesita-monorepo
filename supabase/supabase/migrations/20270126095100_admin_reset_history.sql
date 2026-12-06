-- MESITA-6173: who ran a database reset. One row per wipe or files-only purge
-- the admin-database-reset EF carried out: the actor, their email, which form
-- ran, and a short result summary. The reset must not erase its own trail, so
-- the table is on the survival list (admin_reset_preserve). Additive and
-- idempotent; EF-only (service_role), RLS on with no policy.

create table if not exists public.admin_reset_history (
  id            bigint generated always as identity primary key,
  actor_user_id uuid,
  actor_email   text not null,
  storage_only  boolean not null default false,
  result        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

alter table public.admin_reset_history enable row level security;
revoke all on table public.admin_reset_history from public, anon, authenticated;
grant select, insert on table public.admin_reset_history to service_role;

comment on table public.admin_reset_history is
  'MESITA-6173: one row per database reset (full wipe or files-only purge): who ran it (actor_user_id, actor_email), which form (storage_only), a result summary and when. Written by the admin-database-reset EF after the work; survives the wipe via admin_reset_preserve. RLS on, no policy: Edge Functions only.';

insert into public.admin_reset_preserve (table_name, reason) values
  ('admin_reset_history', 'MESITA-6173: the record of who ran each reset must outlive the reset itself.')
on conflict (table_name) do nothing;
