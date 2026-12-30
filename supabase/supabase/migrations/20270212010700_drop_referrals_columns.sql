-- MESITA-8209: the last of Referrals (removed 2026-12-30, MESITA-8157, never
-- used): its columns on live tables, and payout_open's second kind.
--
-- Read in production on 2026-12-30: no row of place_creation_payments or
-- premier_refill_purchases holds a partner_code, a list_amount_cents or a
-- discount above 0; payout_config's three referral columns are null in both
-- modes; payouts holds no referral. Nothing in functions/ reads any of them.
--
-- Dropping a column takes its checks and its partial index with it. A payout is
-- a refund, and payout_open answers not_set_up to any other kind as it always did.
--
-- Rollback: a follow-up migration that adds the columns and checks back, all
-- empty, and recreates payout_open from 20270202100000_payouts.sql.

create or replace function public.payout_open(
  p_request_id uuid,
  p_consumer_id uuid,
  p_livemode boolean,
  p_kind text,
  p_pays uuid[],
  p_amount_cents integer,
  p_currency text,
  p_pressed_by uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_payee public.payees;
  v_config public.payout_config;
  v_payout public.payouts;
  v_pays uuid[];
  v_account text;
begin
  if not coalesce((select (c.feature_flags -> 'global_payouts') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('code', 'not_available');
  end if;
  select array_agg(distinct x order by x) into v_pays from unnest(p_pays) x;

  -- The lock: everything this person is paid goes through their one row.
  select * into v_payee from public.payees
   where consumer_id = p_consumer_id and livemode = p_livemode
     for update;
  if not found then
    return jsonb_build_object('code', 'needs_bank');
  end if;

  select * into v_payout from public.payouts where request_id = p_request_id;
  if found then
    if v_payout.payee_id <> v_payee.id or v_payout.kind <> p_kind or v_payout.pays <> v_pays
       or v_payout.amount_cents <> p_amount_cents or v_payout.currency <> p_currency then
      return jsonb_build_object('code', 'request_reused');
    end if;
    return jsonb_build_object('result', 'joined', 'payout', to_jsonb(v_payout));
  end if;

  select * into v_payout from public.payouts
   where payee_id = v_payee.id and kind = p_kind and status <> 'canceled' and pays && v_pays
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('result', 'taken', 'payout', to_jsonb(v_payout));
  end if;

  select * into v_config from public.payout_config where livemode = p_livemode;
  v_account := case p_kind when 'refund' then v_config.refund_account end;
  if v_account is null then
    return jsonb_build_object('code', 'not_set_up');
  end if;
  if not v_payee.ready then
    return jsonb_build_object('code', 'needs_bank');
  end if;
  if v_payee.bank_changed_at + make_interval(days => v_config.bank_change_wait_days) > now() then
    return jsonb_build_object('code', 'bank_changed',
      'payable_at', v_payee.bank_changed_at + make_interval(days => v_config.bank_change_wait_days));
  end if;

  insert into public.payouts (request_id, payee_id, livemode, kind, pays, amount_cents, currency,
                              financial_account, stripe_payout_method_id, pressed_by)
  values (p_request_id, v_payee.id, p_livemode, p_kind, v_pays, p_amount_cents, p_currency,
          v_account, v_payee.stripe_payout_method_id, p_pressed_by)
  returning * into v_payout;
  return jsonb_build_object('result', 'opened', 'payout', to_jsonb(v_payout));
end;
$function$;

alter table public.payouts drop constraint if exists payouts_kind_check;
alter table public.payouts add constraint payouts_kind_check check (kind = 'refund');

alter table public.payout_config
  drop column if exists referral_account,
  drop column if exists referral_min_usd_cents,
  drop column if exists referral_wait_days;

alter table public.place_creation_payments
  drop column if exists partner_code,
  drop column if exists list_amount_cents,
  drop column if exists discount_cents;

alter table public.premier_refill_purchases
  drop column if exists partner_code,
  drop column if exists list_amount_cents,
  drop column if exists discount_cents;

comment on table public.payees is
  'MESITA-7129: a guest Mesita can pay, one row per guest and Stripe mode. Holds Stripe''s ids only, never a bank detail. EF-only.';
