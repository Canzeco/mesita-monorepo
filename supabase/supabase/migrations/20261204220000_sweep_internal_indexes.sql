-- MESITA-5454 8c (MESITA-5516): the sweep's schema half.

-- ━━━ 1. Contract of MESITA-5515 (#5426, live) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Each was one plain UPDATE; the Edge Functions now write it through the
-- table's one writer (writeConsumerPayMethod, writeConsumerPlan,
-- markHoldCancelled).
drop function public.consumer_set_pay_method(uuid, text);
drop function public.consumer_plan_sync(uuid, text, text, boolean, timestamptz, boolean);
drop function public.wallet_hold_cancelled(uuid);

-- ━━━ 2. `story` is a CHECK, not a trigger ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The Instagram story reward was retired (MESITA-4766). One test-mode row
-- (livemode false, 2026-11-23) is all that is left of it; it goes, and the
-- kind leaves both checks. The append-only trigger guards UPDATE only.
delete from public.wallet_entries where kind = 'story' and livemode = false;

drop trigger wallet_entries_refuse_story on public.wallet_entries;
drop function public.wallet_entries_refuse_story();

alter table public.wallet_entries
  drop constraint wallet_entries_kind_chk,
  add constraint wallet_entries_kind_chk check (kind = any (array[
    'prepay', 'voucher', 'bonus', 'cashback', 'spend', 'reversal', 'refund',
    'gift_out', 'gift_in', 'gift_back'])),
  drop constraint wallet_entries_kind_shape_chk,
  add constraint wallet_entries_kind_shape_chk check (
    case kind
      when 'prepay' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
      when 'voucher' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
      when 'bonus' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
      when 'cashback' then amount_cents > 0 and bill_id is not null and purchase_id is null and payment_id is null and gift_id is null
      when 'spend' then amount_cents < 0 and payment_id is not null and purchase_id is null and gift_id is null
      when 'reversal' then amount_cents < 0 and (purchase_id is not null or payment_id is not null) and gift_id is null
      when 'refund' then amount_cents > 0 and payment_id is not null and purchase_id is null and gift_id is null
      when 'gift_out' then amount_cents < 0 and gift_id is not null and purchase_id is null and payment_id is null
      when 'gift_in' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
      when 'gift_back' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
      else false
    end);

-- ━━━ 3. Trigger functions live in schema `internal` ━━━━━━━━━━━━━━━━━━━━━━━━
-- PostgREST exposes public and graphql_public only, so nothing here is an
-- RPC. A trigger binds its function by oid: moving the function changes no
-- trigger, and firing one checks no privilege. Bodies keep their own
-- search_path (public, or "" with qualified names).
create schema if not exists internal;
revoke all on schema internal from public, anon, authenticated;
grant usage on schema internal to service_role;

do $move$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prorettype = 'trigger'::regtype
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set schema internal', f);
    execute format('revoke all on function %s from public, anon, authenticated',
      replace(f::text, 'public.', 'internal.'));
  end loop;
end $move$;

-- ━━━ 4. One index on each foreign key (performance advisor, 23) ━━━━━━━━━━━━
create index if not exists admin_operator_events_actor_user_id_idx on public.admin_operator_events (actor_user_id);
create index if not exists consumer_analytics_events_consumer_id_idx on public.consumer_analytics_events (consumer_id);
create index if not exists consumer_bill_closures_place_id_idx on public.consumer_bill_closures (place_id);
create index if not exists consumer_suspensions_place_id_idx on public.consumer_suspensions (place_id);
create index if not exists pay_codes_place_id_idx on public.pay_codes (place_id);
create index if not exists place_creation_payments_place_id_idx on public.place_creation_payments (place_id);
create index if not exists place_credit_lines_terms_version_idx on public.place_credit_lines (terms_version);
create index if not exists place_enrichment_runs_actor_user_id_idx on public.place_enrichment_runs (actor_user_id);
create index if not exists place_invites_accepted_by_idx on public.place_invites (accepted_by);
create index if not exists place_invites_invited_by_idx on public.place_invites (invited_by);
create index if not exists place_open_events_consumer_id_idx on public.place_open_events (consumer_id);
create index if not exists place_verification_codes_consumer_id_idx on public.place_verification_codes (consumer_id);
create index if not exists premier_refill_purchases_place_id_idx on public.premier_refill_purchases (place_id);
create index if not exists share_opens_place_id_idx on public.share_opens (place_id);
create index if not exists share_signups_place_id_idx on public.share_signups (place_id);
create index if not exists social_blocks_blocked_id_idx on public.social_blocks (blocked_id);
create index if not exists social_reports_consumer_id_idx on public.social_reports (consumer_id);
create index if not exists social_reports_reported_id_idx on public.social_reports (reported_id);
create index if not exists wallet_gifts_recipient_id_idx on public.wallet_gifts (recipient_id);
create index if not exists wallet_purchases_basket_payment_intent_idx on public.wallet_purchases (basket_lead_id, stripe_payment_intent_id);
create index if not exists wallet_purchases_place_id_idx on public.wallet_purchases (place_id);
create index if not exists wallet_refund_attempts_payment_id_idx on public.wallet_refund_attempts (payment_id);
create index if not exists wallet_refund_attempts_purchase_id_idx on public.wallet_refund_attempts (purchase_id);

-- The table is app_config since MESITA-3953; its index keeps the old name.
alter index if exists public.idx_app_settings_updated_by rename to app_config_updated_by_idx;

-- ━━━ 5. One observation scan per catalog call ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- catalog_rank_lanes reads discovery_growth_bases on every Home and Search
-- list. Its join to google_review_observations ran inside the per-place
-- loop: one table scan per place (291 per call, measured 2026-12-04). The
-- window's observations are now read once and joined from memory; the rows
-- out are the same.
do $growth$
declare
  def text := pg_get_functiondef('public.discovery_growth_bases(boolean,text[],timestamptz)'::regprocedure);
  fixed text;
begin
  fixed := replace(replace(def,
'  spans as (
    select g.id,',
'  obs as materialized (
    select o.place_id, o.google_place_id, o.observed_at, o.review_count
      from public.google_review_observations o
     where o.observed_at >= p_now - interval ''90 days''
       and o.observed_at <= p_now
  ),
  spans as (
    select g.id,'),
'      join public.google_review_observations o
        on o.place_id = g.id
       and o.google_place_id = g.google_place_id
       and o.observed_at >= p_now - interval ''90 days''
       and o.observed_at <= p_now',
'      join obs o
        on o.place_id = g.id
       and o.google_place_id = g.google_place_id');
  if fixed = def or fixed !~ 'join obs o' then
    raise exception 'discovery_growth_bases: body not as expected, nothing rewritten';
  end if;
  execute fixed;
end $growth$;
