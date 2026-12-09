-- MESITA-6479 — a guest's Premier ended and the owner had no take-over
-- (pricing plan step 5, the under-48-hour fallback MESITA-6468 left out).
--
-- When a payer's subscription on a claimed place ends (customer.subscription.
-- deleted lands the row `canceled`; the place drops to Standard in the same
-- transaction) and the owner scheduled no take-over, the owner is told once:
-- one Me › Notifications row, then one push (the Edge Functions',
-- _shared/premier/subscription-notices.ts, switch premier_billing). The row
-- opens Business › Premier, where the owner subscribes through the normal
-- subscription Checkout. The place stays Standard until the owner pays.
--
--   consumer_notifications.kind   + 'premier_take_over'
--   consumer_notifications_premier_take_over_key
--                                 one row per payload->>'key' (= the ended
--                                 row's id), so a replayed event, a second
--                                 delivery or the cron net write one row.
--   premier_take_over_notice(row) the one writer. Writes nothing unless the
--                                 row is `canceled`, the place has a live
--                                 owner who is not the payer, and the place
--                                 holds no `scheduled`, `active` or
--                                 `past_due` row (a take-over, or Premier
--                                 still on).
--
-- Additive and idempotent: a wider kind check, one partial unique index, one
-- function. No data changes. Rollback: drop the function and the index, put
-- the kind check back without 'premier_take_over'.

-- ── 1. The kind ──────────────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid',
                  'premier_renewal', 'premier_renewal_failed', 'premier_ended', 'premier_take_over'));

create unique index if not exists consumer_notifications_premier_take_over_key
  on public.consumer_notifications ((payload ->> 'key'))
  where kind = 'premier_take_over';

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230), credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes; MESITA-5757), bill_paid (a bill paid; payload key = bill id, bill_id, place_id, place_name, place_photo_url, amount_cents = credit + cash + card, credit_cents, bill_cents, tip_cents, currency, tender, livemode, paid_at; MESITA-5809), premier_renewal (a Premier year renews in seven days; payload key = subscription id, subscription_id, place_id, place_name, place_photo_url, tier, renews_at, amount_cents, currency, role = payer | owner; MESITA-6471), premier_renewal_failed | premier_ended (the payer''s Premier renewal failed and Stripe retries, or the retries ran out and the place is Standard; payload key = <subscription id>:<kind>:<invoice or end>, subscription_id, place_id, place_name, place_photo_url, tier, current_period_end, livemode; MESITA-6472) and premier_take_over (to the owner: a guest''s Premier on their place ended with no take-over, the place is Standard until the owner subscribes; payload key = <subscription id>:premier_take_over, subscription_id, place_id, place_name, place_photo_url, tier, ended_at, livemode; MESITA-6479). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 2. The one writer ────────────────────────────────────────────────────────
create or replace function public.premier_take_over_notice(p_row_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  s public.premier_subscriptions;
  v_key text;
  v_owner uuid;
  v_nid uuid;
  v_new boolean := false;
begin
  select * into s from public.premier_subscriptions where id = p_row_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'unknown_row'); end if;
  if s.status <> 'canceled' then return jsonb_build_object('ok', false, 'code', 'not_ended'); end if;

  -- The place's live owner today, when not the payer.
  select m.consumer_id into v_owner
    from public.place_members m
    join public.consumers c on c.id = m.consumer_id and c.deleted_at is null
   where m.place_id = s.place_id
     and m.role = 'owner'
     and m.revoked_at is null
     and m.expires_at > now()
   order by m.verified_at nulls last, m.id
   limit 1;
  if v_owner is null then return jsonb_build_object('ok', false, 'code', 'no_owner'); end if;
  if v_owner is not distinct from s.payer_id then return jsonb_build_object('ok', false, 'code', 'owner_paid'); end if;

  -- A take-over scheduled (or already running), or Premier still on through
  -- another row: nothing to offer.
  if exists (
    select 1 from public.premier_subscriptions o
     where o.place_id = s.place_id and o.id <> s.id
       and o.status in ('scheduled', 'active', 'past_due')
  ) then
    return jsonb_build_object('ok', false, 'code', 'take_over_scheduled');
  end if;

  v_key := s.id::text || ':premier_take_over';
  insert into public.consumer_notifications (consumer_id, kind, payload)
  select v_owner, 'premier_take_over',
         jsonb_strip_nulls(jsonb_build_object(
           'key', v_key,
           'subscription_id', s.id,
           'place_id', s.place_id,
           'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
           'place_photo_url', nullif(pp.photos[1], ''),
           'tier', s.tier,
           'ended_at', s.current_period_end,
           'livemode', s.livemode))
    from (select 1) one
    left join public.places pp on pp.id = s.place_id
  on conflict ((payload ->> 'key')) where kind = 'premier_take_over' do nothing
  returning id into v_nid;
  v_new := v_nid is not null;
  if v_nid is null then
    select n.id, n.consumer_id into v_nid, v_owner from public.consumer_notifications n
     where n.kind = 'premier_take_over' and n.payload ->> 'key' = v_key;
  end if;

  raise log '[premier-take-over] %', jsonb_build_object('row_id', s.id, 'owner', v_owner, 'notification', v_nid, 'new', v_new);
  return jsonb_build_object('ok', true, 'owner_id', v_owner, 'notification_id', v_nid, 'new', v_new);
end;
$function$;

revoke all on function public.premier_take_over_notice(uuid) from public, anon, authenticated;
grant execute on function public.premier_take_over_notice(uuid) to service_role;

comment on function public.premier_take_over_notice(uuid) is
  'MESITA-6479: a guest''s ended Premier subscription offered to the place''s owner once. Writes the owner''s Me › Notifications row (kind premier_take_over, key <row>:premier_take_over) only when the row is canceled, the live owner is not the payer, and the place holds no scheduled, active or past_due row. A second call writes nothing and answers the same notification id with new false. Service role only.';
