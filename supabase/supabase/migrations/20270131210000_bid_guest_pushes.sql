-- MESITA-6767 — Bids 3: the guest hears about their bid.
--
-- A guest sends a bid and puts the phone down. Three endings, each one row in
-- Me › Notifications and one push (switch `bid_guest`, policy.ts):
--
--   accepted   the credit_arrived row the credit already writes, now naming
--              its bid (payload bid_id), so the push says "{Place} · Accepted
--              your bid. MX$1,000 in credits now, MX$500 bonus in 1 hour."
--              and a tap opens the bid's ticket. One row, one push: the
--              credit's own (_shared/wallet/credit-push.ts).
--   failed     the bank declined the card at Accept (MESITA-6765: failed is
--              only a Stripe card_error now). A bid_ended row, outcome failed,
--              naming the place that tried.
--   expired    no place accepted in time. A bid_ended row, outcome expired.
--
--   consumer_notifications.kind     + 'bid_ended'
--   consumer_notifications_bid_ended_key
--                                   one row per bid (payload->>'key' = the
--                                   bid id), so every path that ends a bid
--                                   writes one row.
--   wallet_bid_ended_notice(bid)    the one writer of bid_ended.
--   wallet_bids_ended_notice        AFTER UPDATE OF status trigger: a bid that
--                                   becomes failed or expired, whoever moved
--                                   it (business-bid-accept's close, the
--                                   minute cron wallet_bids_expire, an
--                                   Accept that found it past its time). A
--                                   failed write is a warning, never a
--                                   failed status change.
--   wallet_bid_guest_pushes_due     the bid_ended rows of the last 10
--                                   minutes whose push is still owed, for
--                                   cron-bid-pushes (the claim is
--                                   consumer_push_event_claim, as for every
--                                   guest push).
--   wallet_notify_purchase_credited re-created from
--                                   20270126092300_credit_arrived_notification
--                                   with one more payload field: bid_id, for
--                                   a bid's purchase (voucher 'bid').
--   push-bids (cron)                its gate also opens while a bid_ended row
--                                   of the last 10 minutes is unsent, so an
--                                   expiry after the last live bid is still
--                                   pushed.
--
-- Additive: a wider kind check, two indexes, three functions, one trigger,
-- one replaced function with the same signature, the cron job re-created.
-- No data changes.
--
-- ROLLBACK (a forward migration): drop trigger wallet_bids_ended_notice on
-- public.wallet_bids; drop the three functions; re-run
-- wallet_notify_purchase_credited of 20270126092300 and the push-bids
-- schedule of 20270129204500; put the kind check back without 'bid_ended'
-- (only once no such row is left).

-- ── 1. The kind ──────────────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid',
                  'premier_renewal', 'premier_renewal_failed', 'premier_ended', 'premier_take_over',
                  'bid_ended'));

create unique index if not exists consumer_notifications_bid_ended_key
  on public.consumer_notifications ((payload ->> 'key'))
  where kind = 'bid_ended';

-- The cron's gate and the due list read the last minutes only.
create index if not exists consumer_notifications_bid_ended_at_idx
  on public.consumer_notifications (created_at)
  where kind = 'bid_ended';

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230), credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes, and bid_id when the purchase is a won bid''s; MESITA-5757, MESITA-6767), bill_paid (a bill paid; payload key = bill id, bill_id, place_id, place_name, place_photo_url, amount_cents = credit + cash + card, credit_cents, bill_cents, tip_cents, currency, tender, livemode, paid_at; MESITA-5809), premier_renewal (a Premier year renews in seven days; payload key = subscription id, subscription_id, place_id, place_name, place_photo_url, tier, renews_at, amount_cents, currency, role = payer | owner; MESITA-6471), premier_renewal_failed | premier_ended (the payer''s Premier renewal failed and Stripe retries, or the retries ran out and the place is Standard; payload key = <subscription id>:<kind>:<invoice or end>, subscription_id, place_id, place_name, place_photo_url, tier, current_period_end, livemode; MESITA-6472), premier_take_over (to the owner: a guest''s Premier on their place ended with no take-over, the place is Standard until the owner subscribes; payload key = <subscription id>:premier_take_over, subscription_id, place_id, place_name, place_photo_url, tier, ended_at, livemode; MESITA-6479) and bid_ended (the guest''s bid closed unwon: outcome failed, the card declined at a place''s Accept, or expired, no place accepted; payload key = bid id, bid_id, outcome, place_id, place_name, place_photo_url (failed only: the place that tried), amount_cents, currency, livemode, ended_at; MESITA-6767). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 2. The writer of bid_ended ───────────────────────────────────────────────
create or replace function public.wallet_bid_ended_notice(p_bid_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_place uuid;
  v_id uuid;
begin
  select * into v from public.wallet_bids where id = p_bid_id;
  if not found or v.consumer_id is null or v.status not in ('failed', 'expired')
     or not exists (select 1 from public.consumers c where c.id = v.consumer_id and c.deleted_at is null) then
    return null;
  end if;
  -- A declined card names the place whose Accept charged it; an expired bid
  -- names none.
  v_place := case when v.status = 'failed' then v.accepted_place_id end;

  insert into public.consumer_notifications (consumer_id, kind, payload)
  select v.consumer_id, 'bid_ended',
         jsonb_strip_nulls(jsonb_build_object(
           'key', v.id::text,
           'bid_id', v.id,
           'outcome', v.status,
           'place_id', v_place,
           'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
           'place_photo_url', nullif(pp.photos[1], ''),
           'amount_cents', v.amount_cents,
           'currency', v.currency,
           'livemode', v.livemode,
           'ended_at', coalesce(v.ended_at, now())))
    from (select 1) one
    left join public.places pp on pp.id = v_place
  on conflict ((payload ->> 'key')) where kind = 'bid_ended' do nothing
  returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function public.wallet_bid_ended_notice(uuid) from public, anon, authenticated;
grant execute on function public.wallet_bid_ended_notice(uuid) to service_role;
comment on function public.wallet_bid_ended_notice(uuid) is
  'MESITA-6767: the one Me › Notifications bid_ended row of a bid that closed unwon (failed: the card declined at Accept, naming that place; expired: no place accepted). One row per bid (consumer_notifications_bid_ended_key). Nothing for a live, accepting, accepted or cancelled bid, nor for a guest who closed their account. Answers the new row''s id, or null. Called by the wallet_bids_ended_notice trigger. Service role only.';

create or replace function internal.wallet_bids_ended_notice_trg()
 returns trigger
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
begin
  -- The notice never stops a bid from ending: a failed write is a warning.
  begin
    perform public.wallet_bid_ended_notice(new.id);
  exception when others then
    raise warning 'MESITA-6767: bid_ended notice not written for bid %: %', new.id, sqlerrm;
  end;
  return null;
end;
$function$;
revoke all on function internal.wallet_bids_ended_notice_trg() from public, anon, authenticated;

drop trigger if exists wallet_bids_ended_notice on public.wallet_bids;
create trigger wallet_bids_ended_notice
  after update of status on public.wallet_bids
  for each row
  when (new.status in ('failed', 'expired') and old.status is distinct from new.status)
  execute function internal.wallet_bids_ended_notice_trg();

-- ── 3. What the cron still owes ──────────────────────────────────────────────
create or replace function public.wallet_bid_guest_pushes_due(p_livemode boolean, p_limit integer default 200)
 returns table (notification_id uuid, consumer_id uuid, payload jsonb)
 language sql
 stable
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  select n.id, n.consumer_id, n.payload
    from public.consumer_notifications n
    left join public.consumer_push_sends s on s.notification_id = n.id
   where n.kind = 'bid_ended'
     and n.created_at > now() - interval '10 minutes'
     and (n.payload ->> 'livemode')::boolean is not distinct from p_livemode
     and (s.notification_id is null
          or (s.sent_at is null and s.attempts < 3
              and (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')))
   order by n.created_at, n.id
   limit greatest(coalesce(p_limit, 200), 0);
$function$;
revoke all on function public.wallet_bid_guest_pushes_due(boolean, integer) from public, anon, authenticated;
grant execute on function public.wallet_bid_guest_pushes_due(boolean, integer) to service_role;
comment on function public.wallet_bid_guest_pushes_due(boolean, integer) is
  'MESITA-6767: the bid_ended rows of p_livemode written in the last 10 minutes whose push is still owed: never offered, or not sent with a try left and no fresh claim. Oldest first, at most p_limit. The send itself takes consumer_push_event_claim, so a row goes out once. Called by cron-bid-pushes. Service role only.';

-- ── 4. credit_arrived names its bid ──────────────────────────────────────────
-- 20270126092300's body; the first insert adds bid_id (a bid's purchase is
-- never part of a basket, so the add-into branch is unchanged).
create or replace function public.wallet_notify_purchase_credited(
  p_purchase_id uuid, p_bonus_at timestamptz)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v public.wallet_purchases;
  v_key text;
  v_id uuid;
  v_payload jsonb;
  v_bonus_at timestamptz;
  v_credited_at timestamptz;
  v_bonus_cents integer;
  v_bid uuid;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id;
  if not found or v.consumer_id is null or v.status <> 'paid'
     or not exists (select 1 from public.consumers c where c.id = v.consumer_id) then
    return null;
  end if;
  v_key := coalesce(v.basket_lead_id, v.id)::text;
  v_bonus_at := case when coalesce(v.bonus_cents, 0) > 0 then p_bonus_at end;
  -- MESITA-6767: a won bid's credit names the bid, so its push says the bid
  -- was accepted and a tap opens the bid's ticket.
  if v.voucher = 'bid' then
    v_bid := coalesce((select b.id from public.wallet_bids b where b.purchase_id = v.id limit 1), v.request_id);
  end if;

  insert into public.consumer_notifications (consumer_id, kind, payload)
  select v.consumer_id, 'credit_arrived',
         jsonb_strip_nulls(jsonb_build_object(
           'key', v_key,
           'purchase_ids', jsonb_build_array(v.id::text),
           'place_id', v.place_id,
           'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
           'place_photo_url', nullif(pp.photos[1], ''),
           'amount_cents', v.amount_cents,
           'bonus_cents', coalesce(v.bonus_cents, 0),
           'currency', v.currency,
           'livemode', v.livemode,
           'credited_at', now(),
           'bonus_at', v_bonus_at,
           'bonus_wait_minutes', case when v_bonus_at is not null
             then greatest(0, round(extract(epoch from (v_bonus_at - now())) / 60))::integer end,
           'bid_id', v_bid))
    from (select 1) one
    left join public.places pp on pp.id = v.place_id
  on conflict ((payload ->> 'key')) where kind = 'credit_arrived' do nothing
  returning id into v_id;
  if v_id is not null then
    return v_id;
  end if;

  -- A basket's other row wrote it first: add this one, once.
  select n.id, n.payload into v_id, v_payload
    from public.consumer_notifications n
   where n.kind = 'credit_arrived' and n.payload ->> 'key' = v_key
   for update;
  if v_id is null or coalesce(v_payload -> 'purchase_ids', '[]'::jsonb) @> jsonb_build_array(v.id::text) then
    return v_id;
  end if;

  v_credited_at := coalesce((v_payload ->> 'credited_at')::timestamptz, now());
  v_bonus_at := greatest((v_payload ->> 'bonus_at')::timestamptz, v_bonus_at);
  v_bonus_cents := coalesce((v_payload ->> 'bonus_cents')::integer, 0) + coalesce(v.bonus_cents, 0);
  update public.consumer_notifications
     set payload = jsonb_strip_nulls(v_payload || jsonb_build_object(
           'purchase_ids', coalesce(v_payload -> 'purchase_ids', '[]'::jsonb) || jsonb_build_array(v.id::text),
           'amount_cents', coalesce((v_payload ->> 'amount_cents')::integer, 0) + v.amount_cents,
           'bonus_cents', v_bonus_cents,
           'bonus_at', v_bonus_at,
           'bonus_wait_minutes', case when v_bonus_at is not null and v_bonus_cents > 0
             then greatest(0, round(extract(epoch from (v_bonus_at - v_credited_at)) / 60))::integer end))
   where id = v_id;
  return v_id;
end;
$function$;

revoke all on function public.wallet_notify_purchase_credited(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_notify_purchase_credited(uuid, timestamptz) to service_role;

comment on function public.wallet_notify_purchase_credited(uuid, timestamptz) is
  'MESITA-5757: the one Me › Notifications credit_arrived row of a credited purchase (a basket''s rows add into their lead''s one row, each once), keyed by consumer_notifications_credit_arrived_key. MESITA-6767: a won bid''s purchase (voucher bid) also names its bid_id. Called by wallet_credit_purchase inside the credit. Answers the row''s id. Service role only.';

-- ── 5. The cron job's gate ───────────────────────────────────────────────────
select cron.unschedule('push-bids')
where exists (select 1 from cron.job where jobname = 'push-bids');

-- The command's own WHERE is the gate: no request while the `bids` flag is
-- off, or while no bid is live and no bid_ended row of the last 10 minutes
-- is still unsent. It reads the tables directly and writes nothing.
select cron.schedule(
  'push-bids',
  '* * * * *',
  $$
  select internal.cron_http_post(
    job := 'push-bids',
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-bid-pushes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  )
  where (select feature_flags->'bids' from public.app_config where id = 1) = 'true'::jsonb
    and (exists (select 1 from public.wallet_bids where status = 'live' and expires_at > now())
         or exists (
           select 1 from public.consumer_notifications n
            where n.kind = 'bid_ended' and n.created_at > now() - interval '10 minutes'
              and not exists (select 1 from public.consumer_push_sends s
                               where s.notification_id = n.id and (s.sent_at is not null or s.attempts >= 3))));
  $$
);

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'push-bids' and schedule = '* * * * *' and active) then
    raise exception 'MESITA-6767: the push-bids cron job is missing after apply';
  end if;
end $$;
