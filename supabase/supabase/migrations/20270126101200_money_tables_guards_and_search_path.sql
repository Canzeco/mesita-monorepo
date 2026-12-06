-- MESITA-6202 (Super Audit) — the money, bill and verification tables lose
-- their duplicate guards and indexes, and every SECURITY DEFINER function
-- pins one search_path form.
--
--   1. wallet_entries_cashback_once and wallet_entries_purchase_cashback_once
--      are unique indexes on payment_id / purchase_id where kind = 'cashback'.
--      A cashback entry carries neither key (it carries tab_id, then bill_id),
--      so both only ever hold NULLs and enforce nothing. The guard that works
--      is wallet_entries_bill_cashback_once_idx (one cashback per bill).
--      (P3-db-integrity-4)
--   2. wallet_dispute_holds.purchase_id cascaded while every other money
--      foreign key restricts: deleting a purchase silently erased the hold on
--      a dispute. It restricts now. (P3-db-integrity-3)
--   3. wallet_purchases had two indexes led by basket_lead_id: the partial
--      wallet_purchases_basket_lead_idx and the composite
--      wallet_purchases_basket_payment_intent_idx (basket_lead_id,
--      stripe_payment_intent_id). The composite serves both foreign keys
--      (wallet_purchases_basket_lead_fk and the payment-intent one), so the
--      partial one goes. (P3-db-integrity-5)
--   4. Every SECURITY DEFINER function in public and internal pins
--      pg_catalog first and pg_temp last: with pg_temp left out of the list
--      Postgres searches it FIRST for relations, so a session that can create
--      a temp table could shadow one the function reads. Any other schema a
--      function lists (storage, auth, vault, extensions) is kept in place
--      between them; "" becomes pg_catalog, pg_temp. A function already in
--      that form is left alone. scripts/pipeline-audit.ts rejects any
--      other form weekly (check search-path). (P3-db-security-11)
--
-- Additive and idempotent: drops of redundant indexes (if exists), one
-- constraint replaced with the same column and a stricter action, and ALTER
-- FUNCTION ... SET, which touches no data.
-- Rollback: create the two unique indexes and the partial index again from
-- 20261112050000, 20261113220000 and 20261114060000; add the constraint back
-- with on delete cascade; ALTER FUNCTION ... SET search_path = public.

drop index if exists public.wallet_entries_cashback_once;
drop index if exists public.wallet_entries_purchase_cashback_once;

alter table public.wallet_dispute_holds
  drop constraint if exists wallet_dispute_holds_purchase_id_fkey;
alter table public.wallet_dispute_holds
  add constraint wallet_dispute_holds_purchase_id_fkey
  foreign key (purchase_id) references public.wallet_purchases (id) on delete restrict;

drop index if exists public.wallet_purchases_basket_lead_idx;

do $search_path$
declare
  f record;
  v_rest text[];
  v_list text;
begin
  for f in
    select p.oid::regprocedure::text as sig,
           (select substr(c, length('search_path=') + 1)
              from unnest(p.proconfig) c where c like 'search_path=%') as cfg
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where p.prosecdef
       and n.nspname in ('public', 'internal')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     order by 1
  loop
    -- The schemas the function lists now, in order, without the two ends.
    select coalesce(array_agg(s order by o), '{}') into v_rest
      from (
        select btrim(btrim(x), '"') as s, o
          from unnest(string_to_array(coalesce(f.cfg, 'public, extensions'), ',')) with ordinality as t(x, o)
      ) q
     where s <> '' and s not in ('pg_catalog', 'pg_temp');
    v_list := array_to_string(
      array(select quote_ident(s) from unnest('{pg_catalog}'::text[] || v_rest || '{pg_temp}'::text[]) s),
      ', ');
    if f.cfg is distinct from v_list then
      execute format('alter function %s set search_path = %s', f.sig, v_list);
    end if;
  end loop;
end
$search_path$;
