-- MESITA-5757 — a guest is told when the credit they paid for arrives, and
-- again when the bonus arrives: one notification each per purchase.
--
-- Until now the only credit row in Me › Notifications was credit_ready, written
-- by the settle cron when Pending credit (the bonus, 3 hours after the charge)
-- turned Available. The paid part lands Available at once and said nothing, so
-- a purchase the webhook settled after the guest left the page was silent
-- until the bonus.
--
--   consumer_notifications.kind    + 'credit_arrived'
--   consumer_notifications_credit_arrived_key
--                                  one row per payload->>'key' = the purchase
--                                  (a basket's lead), so two settle paths
--                                  racing write one row.
--   wallet_notify_purchase_credited(purchase, bonus time)
--                                  the writer, called by wallet_credit_purchase
--                                  in the transaction that credits, under the
--                                  purchase's row lock. A basket's rows add
--                                  into their lead's one row; a row already
--                                  counted is never added twice.
--   wallet_credit_purchase         unchanged money; its answer on `credited`
--                                  also names the notification (notification_id,
--                                  consumer_id, place_id) for the push.
--   wallet_notify_ready_credit_rows
--                                  the bonus writer's body, answering the rows
--                                  it wrote so the settle cron can push each;
--                                  wallet_notify_ready_credit keeps its
--                                  signature and answers their count, for the
--                                  function deployed before this one.
--
-- A refunded or failed purchase is never credited, so it writes no row. The
-- rows carry amounts; the pushes (_shared/wallet/credit-push.ts) never do.
--
-- Additive and idempotent: a wider kind check, a partial unique index, two new
-- functions and two replaced ones with the same signatures. No data changes.

-- ── 1. The kind ──────────────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived'));

create unique index if not exists consumer_notifications_credit_arrived_key
  on public.consumer_notifications ((payload ->> 'key'))
  where kind = 'credit_arrived';

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230) and credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes; MESITA-5757). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 2. The writer of credit_arrived ──────────────────────────────────────────
-- Called by wallet_credit_purchase after it credited p_purchase_id, in the
-- same transaction. The purchase row is locked by the caller, so one purchase
-- is counted once; two rows of one basket credited at once meet on the
-- notification row: the second insert waits for the first, does nothing, and
-- adds into the row under its lock.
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
begin
  select * into v from public.wallet_purchases where id = p_purchase_id;
  if not found or v.consumer_id is null or v.status <> 'paid'
     or not exists (select 1 from public.consumers c where c.id = v.consumer_id) then
    return null;
  end if;
  v_key := coalesce(v.basket_lead_id, v.id)::text;
  v_bonus_at := case when coalesce(v.bonus_cents, 0) > 0 then p_bonus_at end;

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
             then greatest(0, round(extract(epoch from (v_bonus_at - now())) / 60))::integer end))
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
  'MESITA-5757: the one Me › Notifications credit_arrived row of a credited purchase (a basket''s rows add into their lead''s one row, each once), keyed by consumer_notifications_credit_arrived_key. Called by wallet_credit_purchase inside the credit. Answers the row''s id. Service role only.';

-- ── 3. The credit: the same money, and the row ───────────────────────────────
create or replace function public.wallet_credit_purchase(
  p_purchase_id uuid, p_payment_intent text, p_available_at timestamptz default null,
  p_bonus_available_at timestamptz default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v public.wallet_purchases;
  v_kind text;
  v_at timestamptz := coalesce(p_available_at, now());
  -- A Postgres default cannot name another parameter: worked out here, so a
  -- caller that leaves the bonus time out never gets the bonus early.
  v_bonus_at timestamptz := coalesce(p_bonus_available_at,
                                     greatest(coalesce(p_available_at, now()), now() + interval '3 hours'));
  v_notification uuid;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status in ('paid', 'refunded', 'partly_refunded', 'needs_review') then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  update public.wallet_purchases
     set status = 'paid', paid_at = now(), updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id)
   where id = p_purchase_id;

  v_kind := case when v.voucher is null then 'prepay' else 'voucher' end;
  -- MESITA-5145: what the guest paid is spendable at once; the bonus lands
  -- at its own time (3 hours after the charge).
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
  values (v.consumer_id, v.place_id, v_kind, v.amount_cents, v.currency, v.id, v.livemode, v_at);
  if v.bonus_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'bonus', v.bonus_cents, v.currency, v.id, v.livemode, v_bonus_at);
  end if;

  -- MESITA-5757: the guest is told, once per purchase, whoever credits it.
  -- A courtesy row never undoes the money: a failure is a warning, and the
  -- credit stands.
  begin
    v_notification := public.wallet_notify_purchase_credited(v.id, v_bonus_at);
  exception when others then
    raise warning 'wallet_credit_purchase: credit_arrived not written for %: %', v.id, sqlerrm;
  end;

  return jsonb_strip_nulls(jsonb_build_object(
    'ok', true, 'outcome', 'credited',
    'notification_id', v_notification,
    'consumer_id', v.consumer_id,
    'place_id', v.place_id));
end;
$function$;
revoke all on function public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz) to service_role;

comment on function public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz) is
  'MESITA-5145, MESITA-5757: credits a paid purchase once (under its row lock): what was paid at p_available_at (now), the bonus at p_bonus_available_at (never before now + 3 hours when left out), and its one credit_arrived notification (wallet_notify_purchase_credited). Answers { ok, outcome: credited, notification_id, consumer_id, place_id } or { ok, outcome: already_paid } or { ok: false, code: not_found }. Service role only.';

-- ── 4. The bonus writer, answering its rows ──────────────────────────────────
-- The body of wallet_notify_ready_credit (20261203080000_place_sql_readers.sql),
-- unchanged, answering what it wrote.
create or replace function public.wallet_notify_ready_credit_rows(
  p_livemode boolean,
  p_now timestamptz default now(),
  p_window interval default interval '1 day')
 returns table (notification_id uuid, consumer_id uuid, place_id uuid, place_name text,
                amount_cents integer, currency text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  return query
  with ready as (
    select e.consumer_id, e.place_id, e.currency, e.available_at,
           sum(e.amount_cents)::integer as amount_cents
      from public.wallet_entries e
     where e.livemode = p_livemode
       and e.consumer_id is not null
       and e.amount_cents > 0
       and e.available_at <= p_now
       and e.available_at > p_now - p_window
       and e.available_at > e.created_at + interval '1 minute'
     group by e.consumer_id, e.place_id, e.currency, e.available_at
  ),
  sized as (
    select r.*,
           least(r.amount_cents, (
             select coalesce(sum(b.amount_cents), 0)::integer
               from public.wallet_entries b
              where b.consumer_id = r.consumer_id
                and b.place_id = r.place_id
                and b.currency = r.currency
                and b.livemode = p_livemode
                and b.available_at <= p_now)) as shown_cents
      from ready r
  ),
  ins as (
    insert into public.consumer_notifications as cn (consumer_id, kind, payload)
    select s.consumer_id, 'credit_ready',
           jsonb_strip_nulls(jsonb_build_object(
             'key', concat_ws('|', s.consumer_id, s.place_id, s.currency,
                              case when p_livemode then 'live' else 'test' end,
                              extract(epoch from s.available_at)::bigint),
             'place_id', s.place_id,
             'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
             'place_photo_url', nullif(pp.photos[1], ''),
             'amount_cents', s.shown_cents,
             'currency', s.currency,
             'ready_at', s.available_at))
      from sized s
      join public.consumers c on c.id = s.consumer_id
      left join public.places pp on pp.id = s.place_id
     where s.shown_cents > 0
    on conflict ((payload ->> 'key')) where kind = 'credit_ready' do nothing
    returning cn.id, cn.consumer_id, cn.payload
  )
  select ins.id, ins.consumer_id, (ins.payload ->> 'place_id')::uuid, ins.payload ->> 'place_name',
         (ins.payload ->> 'amount_cents')::integer, ins.payload ->> 'currency'
    from ins;
end;
$function$;

revoke all on function public.wallet_notify_ready_credit_rows(boolean, timestamptz, interval) from public, anon, authenticated;
grant execute on function public.wallet_notify_ready_credit_rows(boolean, timestamptz, interval) to service_role;

comment on function public.wallet_notify_ready_credit_rows(boolean, timestamptz, interval) is
  'MESITA-3293, MESITA-5757: one consumer_notifications credit_ready row per (guest, place, currency, ready time) for positive entries that were Pending and turned Available inside p_window, sized to the smaller of that credit and the place''s Available balance now, never twice (consumer_notifications_credit_ready_key). Answers the rows written (with the amount and currency the push names), for the push. Called once a tick by supabase-cron-settle-wallet. Service role only.';

create or replace function public.wallet_notify_ready_credit(
  p_livemode boolean,
  p_now timestamptz default now(),
  p_window interval default interval '1 day')
 returns integer
 language sql
 security definer
 set search_path to 'public'
as $function$
  select count(*)::integer from public.wallet_notify_ready_credit_rows(p_livemode, p_now, p_window);
$function$;

revoke all on function public.wallet_notify_ready_credit(boolean, timestamptz, interval) from public, anon, authenticated;
grant execute on function public.wallet_notify_ready_credit(boolean, timestamptz, interval) to service_role;

comment on function public.wallet_notify_ready_credit(boolean, timestamptz, interval) is
  'MESITA-3293: the count of wallet_notify_ready_credit_rows, for the settle cron deployed before MESITA-5757. Service role only.';
