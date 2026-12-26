-- MESITA-7996, step 2: drop catalog_membership.enabled and its CHECK.
--
-- The column can only be true: catalog_membership_allowed_only is CHECK (enabled),
-- and MESITA-4576 deleted every row that was not allowed. A row is the
-- permission. Step 1 (#7693) stopped the Edge Functions and the weekly audit
-- reading it, and is live.
--
-- Production, read-only, 2026-12-26: 175 rows, 0 not true. In pg_depend only
-- its default and that CHECK depend on it. No function, view, policy, trigger,
-- index, publication, column default or cron command names it. The three
-- triggers that read the table test only that a row exists.
--
-- Data: the 175 values are copied to internal.catalog_membership_enabled_7996_backup.
-- Lock: catalog-only, ACCESS EXCLUSIVE on catalog_membership, which every write
-- of a place reads; lock_timeout is 3s, so it fails and is retried, never queues.
--
-- The old definitions, verbatim:
--   enabled boolean not null default false
--   constraint catalog_membership_allowed_only check (enabled)
--
-- Rollback: a follow-up migration runs
--   alter table public.catalog_membership add column if not exists enabled boolean not null default true;
--   alter table public.catalog_membership alter column enabled set default false;
--   alter table public.catalog_membership add constraint catalog_membership_allowed_only check (enabled);
--   comment on table public.catalog_membership is
--     'Google''s canonical category list (Table A). One row per type; `enabled` says whether Mesita serves it (MESITA-2891). The family dictionary it carried is gone.';
--   comment on column public.catalog_membership.enabled is
--     'MESITA-2891: this Google category is enabled on Mesita. Atlas lists the enabled and the not-enabled ones; a place whose main Google category is not enabled gets no families.';

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

create table if not exists internal.catalog_membership_enabled_7996_backup (
  slug         text primary key,
  enabled      boolean not null,
  backed_up_at timestamptz not null default now()
);

alter table internal.catalog_membership_enabled_7996_backup enable row level security;

revoke all on table internal.catalog_membership_enabled_7996_backup from public, anon, authenticated;

comment on table internal.catalog_membership_enabled_7996_backup is
  'MESITA-7996: catalog_membership.enabled, copied before the column was dropped. Kept for a rollback; nothing reads it.';

do $$
begin
  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.catalog_membership'::regclass
       and attname = 'enabled' and not attisdropped
  ) then
    execute $copy$
      insert into internal.catalog_membership_enabled_7996_backup (slug, enabled)
      select slug, enabled from public.catalog_membership
      on conflict (slug) do nothing
    $copy$;
  end if;
end;
$$;

-- The CHECK and the default go with the column.
-- contract-drop-ok: #7693 stopped every read; `enabled` left in those files is a constant in code
alter table public.catalog_membership drop column if exists enabled;

comment on table public.catalog_membership is
  'The allow-list: one row per Google category Mesita allows. A category with no row is not allowed (MESITA-4576, MESITA-7996).';
