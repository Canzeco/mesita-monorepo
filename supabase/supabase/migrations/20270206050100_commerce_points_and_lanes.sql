-- MESITA-7373: the Payments factor is the Commerce factor, and Pay Bill earns
-- a point beside Small, Big and Bids (0 to 4).
--
-- Pato, 2026-12-18: "call it commerce exponent, not payments exponent. the
-- more it offers, the bigger. pay bill enabled? +1. small voucher? +1.
-- big? +1. bids? +1."
--
--   1. public.place_commerce_points(p_pay_bill, p_small, p_big, p_bids): the
--      count, pure. TypeScript twin: commercePoints
--      (_shared/discovery/pipeline-signals-score.ts).
--   2. catalog_rank_lanes and map_rank_lanes, rebuilt from their live text to
--      call it. Pay Bill is on when neither Mesita (admin_pay_off) nor the
--      owner (cash_payments) switched it off and the place's open Commerce
--      account holds a live-mode credit line the owner accepted: the rule of
--      checkoutOk and commerceActivePlaces in the Edge Functions. Small, Big
--      and Bids keep their rules, and so does the formula,
--      (1 + points) ^ exponent.
--   3. public.place_payment_points is dropped: only those two read it.
--
-- Home and the Map send exponent 0, so their order and cost do not change.
-- The stored key stays `offersExp`. Writes no row. Idempotent.

create or replace function public.place_commerce_points(
  p_pay_bill boolean,
  p_small boolean,
  p_big boolean,
  p_bids boolean)
returns integer
language sql
immutable
set search_path = ''
as $function$
  select (case when coalesce(p_pay_bill, false) then 1 else 0 end
          + case when coalesce(p_small, false) then 1 else 0 end
          + case when coalesce(p_big, false) then 1 else 0 end
          + case when coalesce(p_bids, false) then 1 else 0 end);
$function$;

revoke all on function public.place_commerce_points(boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_commerce_points(boolean, boolean, boolean, boolean) to service_role;
comment on function public.place_commerce_points(boolean, boolean, boolean, boolean) is
  'MESITA-7373: commerce points, 0 to 4: one each for Pay Bill on, the Small voucher on sale, the Big voucher on sale and Bids on. The caller decides what on means. Read by catalog_rank_lanes and map_rank_lanes (offer_points). Pure: reads no table. Service role only.';

do $rank$
declare
  f regprocedure;
  v_def text;
  v_old constant text :=
'                 select public.place_payment_points(
';
  v_new constant text :=
'                 select public.place_commerce_points(
                          not coalesce(ps.admin_pay_off, false) and coalesce(ps.cash_payments, true)
                            and exists (select 1 from public.place_credit_lines l
                                          join public.commerce_accounts ca on ca.id = l.commerce_account_id
                                         where l.place_id = p.id and ca.status = ''open'' and l.livemode
                                           and l.status = ''approved'' and l.accepted_at is not null),
';
begin
  foreach f in array array[
    'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
    'public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(f);
    if position('public.place_commerce_points(' in v_def) > 0 then
      continue; -- already rebuilt
    end if;
    if position(v_old in v_def) = 0 then
      raise exception 'MESITA-7373: % no longer counts its points the known way', f;
    end if;
    v_def := replace(v_def, v_old, v_new);
    -- catalog_rank_lanes' own comment names the old count.
    v_def := replace(v_def,
      '-- MESITA-6911: payment points, 0 to 3 (Small, Big, Bids), read only
           -- when a lane''s Payments exponent is above 0.',
      '-- MESITA-7373: commerce points, 0 to 4 (Pay Bill, Small, Big, Bids),
           -- read only when a lane''s Commerce exponent is above 0.');
    if position('place_payment_points' in v_def) > 0 then
      raise exception 'MESITA-7373: % still reads the old count', f;
    end if;
    execute v_def;
  end loop;
end $rank$;

drop function if exists public.place_payment_points(boolean, boolean, boolean);
