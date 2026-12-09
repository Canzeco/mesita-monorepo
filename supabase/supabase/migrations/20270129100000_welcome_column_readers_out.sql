-- MESITA-6514, step 1 of 2 (expand): nothing in SQL reads
-- place_settings.voucher_welcome any more.
--
-- Welcome is gone for the MVP (MESITA-6212) and MESITA-6512 stopped
-- place_vouchers_on counting it. Production, read 2026-12-09: 0 rows have the
-- column on; the SQL that still names the column is exactly the six objects
-- below (pg_proc prosrc, pg_depend on the column, pg_trigger; no view, policy
-- or constraint reads it). wallet_open_purchase and the wallet_purchases and
-- cashback_defaults CHECKs name 'voucher_welcome' as a voucher VALUE (old
-- purchases, the preview order), not the column, and stay.
--
--   1. place_vouchers_on takes four arguments (p_admin_off, p_200, p_1000,
--      p_5000); the five-argument one, whose p_welcome was ignored, is dropped
--      once its two callers are redefined.
--   2. catalog_rank_lanes and map_rank_lanes call the four-argument one.
--   3. internal.loyalty_cards_contracts_end stops clearing the column.
--   4. The two place_settings guards stop reading it, and their triggers stop
--      firing on it.
--
-- Steps 2 to 4 rebuild each body from its live definition with only the
-- Welcome text removed (the pattern of 20270128140900), so language,
-- volatility, SECURITY DEFINER and search_path cannot drift from what runs
-- today; each raises if its text did not change or still names the column.
-- CREATE OR REPLACE keeps grants.
--
-- The column itself stays until this deploy is live: main's Edge Functions
-- still select it (contract-drops, supabase/CLAUDE.md), so the DROP COLUMN is
-- step 2, a later migration.

-- ── 1. place_vouchers_on, four arguments ──────────────────────────────────
create or replace function public.place_vouchers_on(
  p_admin_off boolean,
  p_200 boolean,
  p_1000 boolean,
  p_5000 boolean)
returns integer
language sql
immutable
set search_path = ''
as $function$
  select case when coalesce(p_admin_off, false) then 0
              else (case when coalesce(p_200, false) then 1 else 0 end
                    + case when coalesce(p_1000, false) then 1 else 0 end
                    + case when coalesce(p_5000, false) then 1 else 0 end)
         end;
$function$;

revoke all on function public.place_vouchers_on(boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_vouchers_on(boolean, boolean, boolean, boolean) to service_role;
comment on function public.place_vouchers_on(boolean, boolean, boolean, boolean) is
  'MESITA-5647, MESITA-6514: how many of a place''s three voucher switches are on (200, 1000, 5000), 0 while Mesita switched its vouchers off (place_settings.admin_vouchers_off). Read by catalog_rank_lanes and map_rank_lanes (offer_points). Pure: reads no table. Service role only.';

-- ── 2 to 4. Each reader, rebuilt from its live text ───────────────────────
do $readers$
declare
  r record;
  v_old text;
  v_new text;
begin
  for r in
    select * from (values
      ('public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
       array['public.place_vouchers_on(ps.admin_vouchers_off, ps.voucher_welcome,'],
       array['public.place_vouchers_on(ps.admin_vouchers_off,']),
      ('public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure,
       array['public.place_vouchers_on(ps.admin_vouchers_off, ps.voucher_welcome,'],
       array['public.place_vouchers_on(ps.admin_vouchers_off,']),
      ('internal.loyalty_cards_contracts_end()'::regprocedure,
       array[E'\n           voucher_welcome = false,'],
       array['']),
      ('internal.place_payment_settings_loyalty_cards_guard()'::regprocedure,
       array[' or new.voucher_welcome or new.voucher_200',
             E'\n               or (new.voucher_welcome and not old.voucher_welcome)'],
       array[' or new.voucher_200', '']),
      ('internal.place_payment_settings_stripe_guard()'::regprocedure,
       array[E'\n               or new.voucher_welcome;',
             E'\n               or (new.voucher_welcome and not old.voucher_welcome);'],
       array[';', ';'])
    ) as t(f, olds, news)
  loop
    v_old := pg_get_functiondef(r.f);
    v_new := v_old;
    for i in 1 .. array_length(r.olds, 1) loop
      if position((r.olds)[i] in v_new) = 0 then
        raise exception 'MESITA-6514: % no longer contains %', r.f, (r.olds)[i];
      end if;
      v_new := replace(v_new, (r.olds)[i], (r.news)[i]);
    end loop;
    if position('voucher_welcome' in v_new) > 0 then
      raise exception 'MESITA-6514: % still names voucher_welcome', r.f;
    end if;
    execute v_new;
  end loop;
end $readers$;

-- The guards' triggers stop firing on the column (same names, same order of
-- the remaining columns as the live triggers).
drop trigger if exists place_payment_settings_loyalty_cards_guard on public.place_settings;
create trigger place_payment_settings_loyalty_cards_guard
  before insert or update of loyalty_cards, voucher_200, voucher_1000, voucher_5000
  on public.place_settings
  for each row execute function internal.place_payment_settings_loyalty_cards_guard();

drop trigger if exists place_payment_settings_stripe_guard on public.place_settings;
create trigger place_payment_settings_stripe_guard
  before insert or update of pay_cards, prepayments, loyalty_cards, voucher_200, voucher_1000, voucher_5000
  on public.place_settings
  for each row execute function internal.place_payment_settings_stripe_guard();

-- ── 1, end. The five-argument place_vouchers_on has no caller left ─────────
drop function if exists public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean);
