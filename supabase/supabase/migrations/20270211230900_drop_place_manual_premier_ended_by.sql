-- MESITA-7833: public.place_manual_premier.ended_by goes.
--
-- 20261103090000_premier_refill.sql added the column for one writer,
-- premier_end_mesita_days, which stamped who ended Mesita-given days.
-- 20261202213700 dropped that function; nothing has written or read the
-- column since.
--
-- Production, read-only, 2026-12-25:
--   * the table holds 0 rows, so 0 non-null ended_by values;
--   * the column is plain text: no default, no not null, no constraint, no
--     index, no column grant, and pg_depend holds nothing that depends on it;
--   * no function body in any schema names both the table and ended_by. The
--     eight functions that name the table (place_premiers_recompute_due,
--     premier_add_days, premier_manual_tier, premier_refill_check,
--     premier_refill_ends, premier_restack, premier_upgrade_apply,
--     premier_upgrade_quote) and its two trigger functions
--     (internal.place_manual_premier_recompute, internal.touch_updated_at)
--     use no %rowtype, no select * and no to_jsonb on it; the one insert
--     (premier_add_days) lists its columns;
--   * no view, materialized view, policy, column default, cron job or
--     publication names the table.
-- main: the three Edge Function readers select explicit columns without it
-- (place-create-store.ts, refill-read.ts, place-premier-read.ts through
-- MANUAL_COLUMNS in boost.ts); no test and no app names it.
--
-- Data: any non-null value is copied to
-- internal.place_manual_premier_ended_by_7833_backup before the drop. On
-- production that copy moves 0 rows; it is written so a replay on a database
-- that does hold values loses none. The backup table is kept, has no client
-- grant, and carries no foreign key so it outlives its rows.
--
-- Lock: drop column is a catalog-only change; its ACCESS EXCLUSIVE lock on
-- this empty table is instant.
--
-- Rollback: a follow-up migration runs
--   alter table public.place_manual_premier add column if not exists ended_by text;
--   update public.place_manual_premier m set ended_by = b.ended_by
--     from internal.place_manual_premier_ended_by_7833_backup b
--    where b.place_manual_premier_id = m.id;
-- (the update restores nothing on production: the backup is empty there.)

create table if not exists internal.place_manual_premier_ended_by_7833_backup (
  place_manual_premier_id uuid primary key,
  ended_by                text not null,
  backed_up_at            timestamptz not null default now()
);

revoke all on table internal.place_manual_premier_ended_by_7833_backup from public, anon, authenticated;

comment on table internal.place_manual_premier_ended_by_7833_backup is
  'MESITA-7833: the non-null place_manual_premier.ended_by values, copied before the column was dropped. Empty on production (the table held no rows). Kept for a rollback; nothing reads it.';

do $$
begin
  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.place_manual_premier'::regclass
       and attname = 'ended_by' and not attisdropped
  ) then
    insert into internal.place_manual_premier_ended_by_7833_backup (place_manual_premier_id, ended_by)
    select id, ended_by from public.place_manual_premier where ended_by is not null
    on conflict (place_manual_premier_id) do nothing;
  end if;
end;
$$;

alter table public.place_manual_premier drop column if exists ended_by;
