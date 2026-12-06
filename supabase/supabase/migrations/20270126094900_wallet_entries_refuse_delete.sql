-- MESITA-5964 — wallet_entries refuses DELETE and TRUNCATE outside the admin
-- reset.
--
-- The ledger was append-only for UPDATE only (wallet_entries_append_only,
-- MESITA-3097): a service-role DELETE, a TRUNCATE, or a TRUNCATE ... CASCADE
-- from a table it references rewrote the money ledger without a word. Now a
-- BEFORE DELETE row trigger and a BEFORE TRUNCATE statement trigger raise,
-- unless the setting mesita.reset is 'on'.
--
-- admin_reset_database sets it for its own call only, through the function's
-- SET clause (proconfig): Postgres sets it on entry and restores it on exit,
-- so the reset's truncate of every operational table still gets through and
-- nothing outside the call sees the flag. pgTAP pins the clause, so a later
-- CREATE OR REPLACE of the function that drops it fails CI.
--
-- A one-off cleanup that must delete ledger rows says so in its own
-- transaction: select set_config('mesita.reset', 'on', true); (or
-- set local mesita.reset = 'on';) before the delete.
--
-- The flag guards against mistakes, not against a database owner: anyone who
-- can run arbitrary SQL can set it. Clients and Edge Functions reach the
-- table only through PostgREST, which runs no set_config.
--
-- Additive and idempotent: a new function, two triggers (drop if exists, then
-- create), one ALTER FUNCTION ... SET. No row is touched; wallet_entries has
-- no foreign key that deletes into it (every reference to it is RESTRICT or
-- SET NULL, checked on production before merge), so no existing path breaks.
--
-- Rollback: drop trigger wallet_entries_refuse_delete on public.wallet_entries;
--           drop trigger wallet_entries_refuse_truncate on public.wallet_entries;
--           drop function internal.wallet_entries_refuse_delete();
--           alter function public.admin_reset_database() reset mesita.reset;

create or replace function internal.wallet_entries_refuse_delete()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if pg_catalog.current_setting('mesita.reset', true) = 'on' then
    if tg_level = 'ROW' then
      return old;
    end if;
    return null;
  end if;
  raise exception 'wallet_entries is append-only: % refused (MESITA-5964). Write a reversal entry instead; only admin_reset_database (mesita.reset) may empty the ledger.', tg_op
    using errcode = '55000';
end;
$function$;
revoke all on function internal.wallet_entries_refuse_delete() from public, anon, authenticated;
comment on function internal.wallet_entries_refuse_delete() is
  'MESITA-5964: refuses DELETE (row) and TRUNCATE (statement) on wallet_entries unless mesita.reset is on, which admin_reset_database sets for its own call (its SET clause).';

drop trigger if exists wallet_entries_refuse_delete on public.wallet_entries;
create trigger wallet_entries_refuse_delete
  before delete on public.wallet_entries
  for each row execute function internal.wallet_entries_refuse_delete();

drop trigger if exists wallet_entries_refuse_truncate on public.wallet_entries;
create trigger wallet_entries_refuse_truncate
  before truncate on public.wallet_entries
  for each statement execute function internal.wallet_entries_refuse_delete();

-- The reset may empty the ledger, for the length of its own call.
alter function public.admin_reset_database() set mesita.reset to 'on';
