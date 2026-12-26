-- MESITA-7890: public.place_credits_balance(uuid, boolean), the two sums
-- Business › Payments shows as the Credits Balance.
--
-- business-payments-get read them from public.place_money_summary, which also
-- works out windowed sums, a share and a page of rows: the page passed an
-- empty window and read only available_cents and pending_cents. The statement
-- below is place_money_summary's second statement, word for word from its
-- live definition, and the security (definer, search_path, service_role only)
-- is the same.
--
-- Production, read-only, 2026-12-25: for every place with a Commerce account
-- and both livemode values (1 place, 2 pairs), this statement and
-- place_money_summary gave the same two numbers. wallet_entries held 0 rows,
-- so both were 0; wallet_owner_money.test.sql compares the two functions on
-- places that do hold credit.
--
-- Nothing is dropped here. The integration applies this before it deploys the
-- functions that call it (its steps run in order: migrate, then deploy, and a
-- failed migrate skips the deploy). place_money_summary goes in a later
-- migration, once that deploy is live.
--
-- Rollback: point payments-page.ts back at place_money_summary; once that is
-- live, a follow-up migration runs
--   drop function if exists public.place_credits_balance(uuid, boolean);

create or replace function public.place_credits_balance(p_place_id uuid, p_livemode boolean)
returns jsonb
language plpgsql
stable security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_available bigint;
  v_pending bigint;
begin
  select coalesce(sum(amount_cents) filter (where available_at <= now()), 0),
         coalesce(sum(amount_cents) filter (where available_at > now()), 0)
    into v_available, v_pending
    from public.wallet_entries
   -- MESITA-7123: what guests hold in the open Commerce account.
   where commerce_account_id = (select internal.commerce_account_open_id(p_place_id)) and livemode = p_livemode;

  return jsonb_build_object('available_cents', v_available, 'pending_cents', v_pending);
end $function$;

revoke all on function public.place_credits_balance(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_credits_balance(uuid, boolean) to service_role;

comment on function public.place_credits_balance(uuid, boolean) is
  'MESITA-7890: the credit guests hold now in the place''s open Commerce account, in one universe (p_livemode), as {available_cents, pending_cents}: spendable now, and landing later. 0 and 0 with no open account. Service role only.';
