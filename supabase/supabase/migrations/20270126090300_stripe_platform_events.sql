-- MESITA-5672 — Stripe tells Mesita what happened on Mesita's OWN account
-- (Genesis Rule 5: the server decides money from Stripe webhooks). The
-- receiver webhook-stripe-platform-event hears a paid place add and an
-- Upgrade pack: paid, expired, refunded, disputed.
--
--   stripe_platform_events            every event the receiver accepted, by
--                                     Stripe's event id: inserted before the
--                                     work, so a duplicate id is a replay;
--                                     deleted on a 5xx, so Stripe's retry
--                                     runs. The twin of stripe_connect_events
--                                     (the places' accounts).
--   premier_refill_purchases.status   gains 'disputed': a dispute Stripe
--                                     opened on a pack's charge.
--   premier_refill_settle             a disputed purchase is settled already:
--                                     it answers as a replay and adds no days.
--
-- Additive and safe to run twice: a new table, a wider CHECK (every row
-- that passed the old one passes the new one), one function replaced with
-- one more status in its replay list. EF-only: RLS on, no policy, client
-- roles hold nothing.

-- ── 1. The replay table ──────────────────────────────────────────────────
create table if not exists public.stripe_platform_events (
  id text primary key,
  type text not null,
  created integer not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.stripe_platform_events enable row level security;
revoke all on table public.stripe_platform_events from public, anon, authenticated;
grant all on table public.stripe_platform_events to service_role;

comment on table public.stripe_platform_events is
  'MESITA-5672: every Stripe event on Mesita''s own account that webhook-stripe-platform-event accepted, by Stripe''s event id; inserted before processing, so a duplicate id is a replay and is ignored. EF-only.';
comment on column public.stripe_platform_events.processed_at is
  'MESITA-5672: when the receiver finished this event''s work. A row deleted on a 5xx lets Stripe''s retry run.';

-- ── 2. A pack's charge can be disputed ───────────────────────────────────
alter table public.premier_refill_purchases
  drop constraint if exists premier_refill_purchases_status_check;
alter table public.premier_refill_purchases
  add constraint premier_refill_purchases_status_check
  check (status in ('open', 'expired', 'paid', 'granted', 'refunded', 'refund_needed', 'disputed'));

comment on column public.premier_refill_purchases.status is
  'MESITA-3168: open = Checkout in flight; expired = nothing charged; paid = charged, days not written yet (or refused, refund pending); granted = days running; refunded = refused at settle and refunded (TEST), or refunded in Stripe (refusal_code refunded_in_stripe, MESITA-5672); refund_needed = refused in live or the refund failed: refund in the Stripe dashboard; disputed = Stripe opened a dispute on the charge (MESITA-5672). A refund or a dispute does not take back days already written.';

-- ── 3. The settle never adds days to a disputed purchase ─────────────────
-- The body is 20261103140000's, with 'disputed' in the first replay list.
create or replace function public.premier_refill_settle(p_purchase_id uuid, p_payment_intent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v public.premier_refill_purchases;
  r jsonb;
  v_end timestamptz;
begin
  select * into v from public.premier_refill_purchases where id = p_purchase_id for update;
  if not found then
    raise exception 'premier_refill_settle: no purchase %', p_purchase_id using errcode = 'P0002';
  end if;

  if v.status in ('granted', 'refunded', 'refund_needed', 'expired', 'disputed') then
    return jsonb_build_object('outcome', v.status, 'replayed', true, 'ends_at', v.ends_at, 'code', v.refusal_code);
  end if;
  if v.status = 'paid' and v.refusal_code is not null then
    return jsonb_build_object('outcome', 'refused', 'replayed', true, 'code', v.refusal_code);
  end if;

  if v.status = 'open' then
    update public.premier_refill_purchases
       set status = 'paid', paid_at = now(), updated_at = now(),
           stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id)
     where id = v.id and status = 'open';
  end if;

  r := public.premier_add_days(v.place_id, v.tier, v.days, 'purchase',
                               coalesce(v.consumer_id::text, 'guest'), 'purchase:' || v.id::text);

  if r ->> 'result' = 'ok' then
    v_end := (r ->> case when v.tier = 2 then 'ends_at_5x' else 'ends_at_2x' end)::timestamptz;
    update public.premier_refill_purchases
       set status = 'granted', ends_at = coalesce(v_end, now()), updated_at = now()
     where id = v.id and status = 'paid';
    return jsonb_build_object('outcome', 'granted', 'replayed', coalesce((r ->> 'replayed')::boolean, false),
                              'ends_at', coalesce(v_end, now()));
  end if;

  update public.premier_refill_purchases
     set refusal_code = coalesce(r ->> 'code', 'refused'), updated_at = now()
   where id = v.id and status = 'paid';
  return jsonb_build_object('outcome', 'refused', 'replayed', false, 'code', coalesce(r ->> 'code', 'refused'));
end;
$function$;

revoke all on function public.premier_refill_settle(uuid, text) from public, anon, authenticated;
grant execute on function public.premier_refill_settle(uuid, text) to service_role;
