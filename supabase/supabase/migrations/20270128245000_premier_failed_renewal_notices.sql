-- MESITA-6472 — a failed Premier renewal (pricing plan step 10, accepted X2).
--
-- Stripe retries a failed renewal on its own schedule; the place keeps its
-- tier while the subscription is past_due (premier_active counts past_due,
-- MESITA-6461). Stripe dunning cancels the subscription after the last retry;
-- customer.subscription.deleted lands the row `canceled` and the level drops
-- (premier_subscription_sync, MESITA-6463). What was missing: telling people.
--
--   consumer_notifications.kind   + 'premier_renewal_failed', 'premier_ended'
--                                 (keeps MESITA-6471's 'premier_renewal')
--   consumer_notifications_premier_notice_key
--                                 one row per payload->>'key', so a retried
--                                 event, a replay or a second retry of the
--                                 same invoice writes one row.
--   premier_owner_emails          the owner's notices (owner ≠ payer): one row
--                                 per (subscription, kind, key), the outbox an
--                                 email sender drains. Mesita has no email
--                                 provider key yet (needs Pato), so emailed_at
--                                 stays null until one is set.
--   premier_subscription_notice(row, kind, key)
--                                 the one writer of both: the payer's
--                                 Me › Notifications row, the live owner's
--                                 outbox row. Answers the ids, and whether the
--                                 payer's row is new.
--
-- The payer's push is the Edge Functions' (_shared/premier/subscription-
-- notices.ts), behind the premier_billing switch; the row is written whatever
-- the switch says. Additive and idempotent: a wider kind check, one partial
-- unique index, one table, one function. No data changes.

-- ── 1. The kinds ─────────────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid',
                  'premier_renewal', 'premier_renewal_failed', 'premier_ended'));

create unique index if not exists consumer_notifications_premier_notice_key
  on public.consumer_notifications ((payload ->> 'key'))
  where kind in ('premier_renewal_failed', 'premier_ended');

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230), credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes; MESITA-5757), bill_paid (a bill paid; payload key = bill id, bill_id, place_id, place_name, place_photo_url, amount_cents = credit + cash + card, credit_cents, bill_cents, tip_cents, currency, tender, livemode, paid_at; MESITA-5809), premier_renewal (a Premier year renews in seven days; payload key = subscription id, subscription_id, place_id, place_name, place_photo_url, tier, renews_at, amount_cents, currency, role = payer | owner; MESITA-6471) and premier_renewal_failed | premier_ended (the payer''s Premier renewal failed and Stripe retries, or the retries ran out and the place is Standard; payload key = <subscription id>:<kind>:<invoice or end>, subscription_id, place_id, place_name, place_photo_url, tier, current_period_end, livemode; MESITA-6472). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 2. The owner's outbox ────────────────────────────────────────────────────
create table if not exists public.premier_owner_emails (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.premier_subscriptions (id) on delete cascade,
  owner_id        uuid not null references public.consumers (id) on delete cascade,
  kind            text not null check (kind in ('premier_renewal_failed', 'premier_ended')),
  notice_key      text not null check (char_length(notice_key) between 1 and 200),
  created_at      timestamptz not null default now(),
  emailed_at      timestamptz,
  unique (subscription_id, kind, notice_key)
);

create index if not exists premier_owner_emails_owner_id_idx on public.premier_owner_emails (owner_id);
create index if not exists premier_owner_emails_unsent_idx on public.premier_owner_emails (created_at) where emailed_at is null;

comment on table public.premier_owner_emails is
  'MESITA-6472: the Mesita emails a place''s owner is owed about a Premier subscription someone else pays (Stripe''s own emails reach only the payer). One row per (subscription, kind, notice_key), written by premier_subscription_notice. emailed_at stays null until an email provider key exists and a sender drains the outbox. EF-only (service_role).';

alter table public.premier_owner_emails enable row level security;
revoke all on table public.premier_owner_emails from public, anon, authenticated;
grant all on table public.premier_owner_emails to service_role;

-- ── 3. The one writer ────────────────────────────────────────────────────────
create or replace function public.premier_subscription_notice(p_row_id uuid, p_kind text, p_key text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  s public.premier_subscriptions;
  v_key text;
  v_payer uuid;
  v_nid uuid;
  v_new boolean := false;
  v_owner uuid;
  v_oid uuid;
begin
  if p_kind not in ('premier_renewal_failed', 'premier_ended') then
    return jsonb_build_object('ok', false, 'code', 'bad_kind');
  end if;
  if p_key is null or char_length(p_key) not between 1 and 120 then
    return jsonb_build_object('ok', false, 'code', 'bad_key');
  end if;
  select * into s from public.premier_subscriptions where id = p_row_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_row'); end if;

  v_key := s.id::text || ':' || p_kind || ':' || p_key;

  -- The payer: one Me › Notifications row, while their account is open.
  select c.id into v_payer from public.consumers c where c.id = s.payer_id and c.deleted_at is null;
  if v_payer is not null then
    insert into public.consumer_notifications (consumer_id, kind, payload)
    select v_payer, p_kind,
           jsonb_strip_nulls(jsonb_build_object(
             'key', v_key,
             'subscription_id', s.id,
             'place_id', s.place_id,
             'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
             'place_photo_url', nullif(pp.photos[1], ''),
             'tier', s.tier,
             'current_period_end', s.current_period_end,
             'livemode', s.livemode))
      from (select 1) one
      left join public.places pp on pp.id = s.place_id
    on conflict ((payload ->> 'key')) where kind in ('premier_renewal_failed', 'premier_ended') do nothing
    returning id into v_nid;
    v_new := v_nid is not null;
    if v_nid is null then
      select n.id into v_nid from public.consumer_notifications n
       where n.kind in ('premier_renewal_failed', 'premier_ended') and n.payload ->> 'key' = v_key;
    end if;
  end if;

  -- The owner, when not the payer: today's live owner seat.
  select m.consumer_id into v_owner
    from public.place_members m
    join public.consumers c on c.id = m.consumer_id and c.deleted_at is null
   where m.place_id = s.place_id
     and m.role = 'owner'
     and m.revoked_at is null
     and m.expires_at > now()
     and m.consumer_id is distinct from s.payer_id
   order by m.verified_at nulls last, m.id
   limit 1;
  if v_owner is not null then
    insert into public.premier_owner_emails (subscription_id, owner_id, kind, notice_key)
    values (s.id, v_owner, p_kind, p_key)
    on conflict (subscription_id, kind, notice_key) do nothing
    returning id into v_oid;
  end if;

  raise log '[premier-notice] %', jsonb_build_object('row_id', s.id, 'kind', p_kind, 'payer_row', v_nid, 'payer_new', v_new, 'owner_row', v_oid);
  return jsonb_build_object(
    'ok', true,
    'payer_id', v_payer,
    'notification_id', v_nid,
    'payer_new', v_new,
    'owner_id', v_owner,
    'owner_email_id', v_oid);
end;
$function$;

revoke all on function public.premier_subscription_notice(uuid, text, text) from public, anon, authenticated;
grant execute on function public.premier_subscription_notice(uuid, text, text) to service_role;

comment on function public.premier_subscription_notice(uuid, text, text) is
  'MESITA-6472: a failed Premier renewal told once. Writes the payer''s Me › Notifications row (kind premier_renewal_failed | premier_ended, keyed <row>:<kind>:<key>) and, when the place''s live owner is not the payer, one premier_owner_emails row. A second call with the same key writes nothing and answers the same notification id with payer_new false. Service role only.';
