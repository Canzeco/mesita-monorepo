-- MESITA-6466 (pricing plan step 3, C11): the add-a-place checkout sells
-- Premier Pro or Max as a yearly Stripe subscription. With the
-- `premier_subscriptions` flag on, a start that picks Pro or Max opens ONE
-- Checkout in mode `subscription`: the one-time Standard line (US$10) plus
-- the yearly Pro or Max line, charged together now (no trial). The place is
-- still created only from a paid row; the premier_subscriptions row is
-- written once the place exists (premier_subscription_sync, adopt, with the
-- payment row's id). Flag off, nothing here changes a start: every row is
-- `pack`, the one-time year of MESITA-5712.
--
--   plan_mode               'pack' (the one-time 365-day year, as before) or
--                           'subscription' (the yearly subscription); a
--                           subscription always carries a plan (tier 1 or 2)
--                           and never a partner code (referral discounts do
--                           not apply to these products)
--   stripe_subscription_id  the subscription Checkout made, written when the
--                           row is paid; one row per subscription
--
-- amount_cents already allows US$2,000 (MESITA-5681): US$10 + US$1,000 fits.
-- place_create_open keeps one signature (no overload): p_plan_mode is added
-- last with default 'pack', so every call made before is unchanged.

alter table public.place_creation_payments
  add column if not exists plan_mode text not null default 'pack',
  add column if not exists stripe_subscription_id text;

alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_plan_mode_check,
  drop constraint if exists place_creation_payments_subscription_plan_check,
  drop constraint if exists place_creation_payments_subscription_code_check;

alter table public.place_creation_payments
  add constraint place_creation_payments_plan_mode_check
    check (plan_mode in ('pack', 'subscription')),
  add constraint place_creation_payments_subscription_plan_check
    check (plan_mode = 'pack' or plan_tier in (1, 2)),
  add constraint place_creation_payments_subscription_code_check
    check (plan_mode = 'pack' or partner_code is null);

create unique index if not exists place_creation_payments_subscription_key
  on public.place_creation_payments (stripe_subscription_id)
  where stripe_subscription_id is not null;

comment on column public.place_creation_payments.plan_mode is
  'MESITA-6466: pack = the plan is a one-time 365-day year (MESITA-5712); subscription = the plan is a yearly Stripe subscription, written to premier_subscriptions once the place is created.';
comment on column public.place_creation_payments.stripe_subscription_id is
  'MESITA-6466: the Stripe subscription a subscription-mode add''s Checkout made; set when the row is paid.';

drop function if exists public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer);

create or replace function public.place_create_open(
  p_consumer_id uuid,
  p_google_place_id text,
  p_name text,
  p_amount_cents integer,
  p_livemode boolean,
  p_max_open integer default 3,
  p_plan_tier smallint default 0,
  p_place_amount_cents integer default null,
  p_plan_amount_cents integer default 0,
  p_partner_code text default null,
  p_list_amount_cents integer default null,
  p_discount_cents integer default 0,
  p_plan_mode text default 'pack'
)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_row public.place_creation_payments;
  v_tier smallint := coalesce(p_plan_tier, 0);
  v_plan_cents integer := coalesce(p_plan_amount_cents, 0);
  v_place_cents integer := p_place_amount_cents;
begin
  if v_place_cents is null and v_tier = 0 and v_plan_cents = 0 then
    v_place_cents := p_amount_cents;
  end if;

  -- MESITA-6205: two checkouts of one guest opened at once both counted the
  -- open ones before either inserted; the guest's lock makes the count and the
  -- insert one step.
  perform pg_advisory_xact_lock(hashtext('place_create_open:' || p_consumer_id::text));

  insert into public.place_creation_payments
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents,
     partner_code, list_amount_cents, discount_cents, plan_mode)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents,
         p_partner_code, p_list_amount_cents, coalesce(p_discount_cents, 0), coalesce(p_plan_mode, 'pack')
   where (select count(*) from public.place_creation_payments
           where consumer_id = p_consumer_id and status = 'open') < p_max_open
  on conflict (consumer_id, google_place_id) where status = 'open' do nothing
  returning * into v_row;
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'inserted', 'row', to_jsonb(v_row));
  end if;

  select * into v_row from public.place_creation_payments
   where consumer_id = p_consumer_id and google_place_id = p_google_place_id and status = 'open';
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'reused', 'row', to_jsonb(v_row));
  end if;
  return jsonb_build_object('outcome', 'too_many');
end;
$function$;

comment on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text) is
  'MESITA-5180/5681/5752/6466: opens a place_creation_payments row (≤ p_max_open open per guest, one open per guest and place) or returns the open one; p_plan_mode subscription marks a plan sold as a yearly Stripe subscription.';

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text) to service_role;
