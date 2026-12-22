-- MESITA-7661: Pay Bill is always on (Pato, 2026-12-22: "guests spend their
-- credits by paying the bill, so it stays on while you owe food").
--
-- The owner has no Pay Bill switch any more. business-payment-set already
-- refuses turning either stored switch Off (409 pay_bill_always_on,
-- MESITA-7557); this migration makes the stored values and the SQL readers
-- agree. Only Mesita's own switch, place_settings.admin_pay_off, stops Pay
-- Bill at a place: it is not touched here.
--
--   1. Every stored owner Off is turned back on: `cash_payments` (a bill can
--      be opened) at every place, and `pay_cards` (the bill by card) wherever
--      the place holds a live balance limit and a Stripe account that
--      charges, the two things the Stripe guard and Pay Bill itself ask for.
--      From now on putApprovedLimitLive stores both On when a limit goes live.
--      Production on 2026-12-22: 5 rows, 0 with `cash_payments` off and 0 that
--      qualify for `pay_cards`, so this writes nothing there today.
--   2. catalog_rank_lanes and map_rank_lanes, rebuilt from their live text:
--      the Pay Bill commerce point no longer reads the owner's switch
--      (`cash_payments`), only Mesita's and the live balance limit. The twin
--      of payBillOffBy / checkoutOk in the Edge Functions.
--
-- The columns stay: pay_bill_accept_card and the clients still read them, and
-- they now always read On. Idempotent.

update public.place_settings
   set cash_payments = true
 where cash_payments is not true;

update public.place_settings ps
   set pay_cards = true
 where ps.pay_cards is not true
   and exists (select 1 from public.place_payment_accounts a
                where a.place_id = ps.place_id and a.charges_enabled)
   and exists (select 1 from public.place_credit_lines l
                 join public.commerce_accounts ca on ca.id = l.commerce_account_id
                where l.place_id = ps.place_id and ca.status = 'open'
                  and l.status = 'approved' and l.accepted_at is not null);

do $rank$
declare
  f regprocedure;
  v_def text;
  v_old constant text :=
    'not coalesce(ps.admin_pay_off, false) and coalesce(ps.cash_payments, true)';
  v_new constant text :=
    'not coalesce(ps.admin_pay_off, false)';
begin
  foreach f in array array[
    'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
    'public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(f);
    if position(v_old in v_def) = 0 then
      if position('cash_payments' in v_def) = 0 then
        continue; -- already rebuilt
      end if;
      raise exception 'MESITA-7661: % no longer reads Pay Bill the known way', f;
    end if;
    v_def := replace(v_def, v_old, v_new);
    if position('cash_payments' in v_def) > 0 then
      raise exception 'MESITA-7661: % still reads the owner''s Pay Bill switch', f;
    end if;
    execute v_def;
  end loop;
end $rank$;

comment on column public.place_settings.cash_payments is
  'MESITA-7661: the owner''s Pay Bill switch of MESITA-5605, always true now. Pay Bill is always on: business-payment-set refuses Off, and the bill-open gate and the rank lanes no longer read it. Only admin_pay_off stops Pay Bill.';
