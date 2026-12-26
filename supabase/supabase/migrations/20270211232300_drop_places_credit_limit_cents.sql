-- MESITA-7991: public.places.credit_limit_cents goes, and its CHECK
-- places_credit_limit_cents_check with it.
--
-- 20261114210000_credits_limit.sql added it as an admin's own limit for a
-- place (MESITA-3947). 20261202060000_credit_lines.sql (MESITA-5409) carried
-- every value into a legacy credit line and revoked its writer; its own
-- comment has said since "It no longer feeds the limit". The live balance
-- limit is stored in public.place_credit_lines (usd_cents, local_cents,
-- status, one row a request) and read by public.place_credit_limit(uuid,
-- boolean): neither names this column.
--
-- Production, read-only, 2026-12-25:
--   * places holds 5 rows, 0 with a credit_limit_cents: there is no value to
--     lose;
--   * the column is a plain nullable bigint (attnum 46): no default, not
--     generated, no index, no foreign key, no extended statistics, no
--     publication;
--   * pg_depend holds one object on it: the CHECK
--     places_credit_limit_cents_check (credit_limit_cents is null or
--     credit_limit_cents >= 0), which only guards the column it goes with;
--   * no view or materialized view depends on public.places at all
--     (pg_depend through pg_rewrite: 0), and none names the column;
--   * no function body in any schema (prosrc and SQL-standard bodies), no
--     policy, no trigger (definition or column list), no column default or
--     generated expression and no cron.job command names it; no function
--     takes or returns the places row type;
--   * nine functions read a whole places row. Seven (admin_close_place,
--     admin_reopen_place, admin_place_closure_statement, commerce_account_open,
--     commerce_account_state, commerce_account_terminate, place_signal_notice)
--     select * into a places%rowtype variable and read named fields from it,
--     never this one, and never return or serialise the row. The other two
--     (catalog_rank_lanes, map_rank_lanes) use p.* over their own CTE, not
--     over places;
--   * column privileges on it: postgres and service_role only. anon and
--     authenticated hold column-level SELECT on other places columns and none
--     on this one, so no client could ever select it;
--   * pg_stat_statements holds three statements naming it, all DDL (the
--     migrations above and the column comment): no read, no write.
-- main and its history: outside migrations the name appears once,
-- _shared/places/place-read.ts, a key of the PLACE_READ_TABLE lookup (which
-- table holds a column a reader asks for). No reader asks for it: no select
-- string, filter, order, insert or update in any Edge Function, app, package,
-- render or script names it, and none ever did (git log -G over every path but
-- migrations: the lookup key, a pgTAP update removed on 2026-12-02, and the
-- deleted web-consumer's generated database.types.ts, which no query used).
-- No `.from("places").select("*")` exists, so no response loses a key. This PR
-- deletes the lookup key. The 56 retired functions still deployed (55
-- consumer-web-*, admin-places-suggest) were bundled on or after 2026-12-03
-- from those same sources. seed.sql and the pgTAP tests do not name it.
--
-- Data: a place with a value is copied to
-- internal.places_credit_limit_cents_7991_backup before the drop. On
-- production that copy moves 0 rows; it is written so a replay on a database
-- that does hold values loses none. The backup table is kept, has RLS on and
-- no client grant, and carries no foreign key so it outlives its places.
--
-- Lock: drop column is a catalog-only change, no table rewrite, but it takes
-- ACCESS EXCLUSIVE on places, the hottest table. lock_timeout is 3s for this
-- migration's transaction, so behind a long reader it fails (and the
-- migration is retried) instead of queueing every places read behind it.
--
-- Rollback: a follow-up migration runs
--   alter table public.places add column if not exists credit_limit_cents bigint;
--   alter table public.places
--     add constraint places_credit_limit_cents_check
--     check (credit_limit_cents is null or credit_limit_cents >= 0);
--   comment on column public.places.credit_limit_cents is
--     'MESITA-3947, history since MESITA-5409: an admin''s own limit for the place. It no longer feeds the limit: it was carried over into a legacy credit line on 2 Dec 2026, and its writer is revoked.';
--   update public.places p
--      set credit_limit_cents = b.credit_limit_cents
--     from internal.places_credit_limit_cents_7991_backup b
--    where b.place_id = p.id;
-- (the update restores nothing on production: the backup is empty there. The
-- re-added column gets the table's grants, postgres and service_role, as
-- before: client roles hold column grants only, and never held this one.)

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

create table if not exists internal.places_credit_limit_cents_7991_backup (
  place_id           uuid primary key,
  credit_limit_cents bigint not null,
  backed_up_at       timestamptz not null default now()
);

alter table internal.places_credit_limit_cents_7991_backup enable row level security;

revoke all on table internal.places_credit_limit_cents_7991_backup from public, anon, authenticated;

comment on table internal.places_credit_limit_cents_7991_backup is
  'MESITA-7991: the places that held a credit_limit_cents, copied by primary key before the column was dropped. Empty on production (no place held a value). Kept for a rollback; nothing reads it.';

do $$
begin
  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.places'::regclass
       and attname = 'credit_limit_cents' and not attisdropped
  ) then
    execute $copy$
      insert into internal.places_credit_limit_cents_7991_backup (place_id, credit_limit_cents)
      select id, credit_limit_cents from public.places
       where credit_limit_cents is not null
      on conflict (place_id) do nothing
    $copy$;
  end if;
end;
$$;

-- contract-drop-ok: unused no reader ever asked for it; place-read.ts held it only as a lookup key, deleted in this PR
alter table public.places drop column if exists credit_limit_cents;
