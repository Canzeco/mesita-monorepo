-- MESITA-7658 (Pato, 2026-12-22): how a place and its Commerce account end.
--
--   1. Commerce first, then Remove. place_close takes a place out only when
--      it has no Commerce account, its last one is settled, or its open one
--      was never signed and owes nothing (nothing to end:
--      commerce_account_terminate answers not_signed there). Otherwise it is
--      Closing, and the answer says which state the account is in.
--   2. Signals, never automatic. admin_place_signals lists the places with a
--      Commerce account that guests reported closed or refusing their credit,
--      or that Google calls closed. It changes nothing.
--   3. Tell the owner once, behind the flag place_signal_notice (off): a
--      place_reported row in Me › Notifications when the reports of one kind
--      reach the threshold, and place_signal_answer for "we are open".
--
-- The threshold is two keys of app_config.money_config, read with their
-- defaults when absent: closure_report_guests (3) and closure_report_days (30).

-- ── 1. Remove ───────────────────────────────────────────────────────────────

create or replace function public.place_close(p_place_id uuid, p_owner uuid, p_action text, p_livemode boolean, p_by text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_state jsonb;
  v_owed bigint;
  v_currency text;
  v_status text;
  r record;
begin
  if p_action is null or p_action not in ('close', 'cancel') or p_livemode is null then
    raise exception 'place_close: bad call (%)', p_action;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if p_owner is null or internal.place_owner(p_place_id) is distinct from p_owner then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p_action = 'cancel' then
    update public.place_handovers set closing_at = null where place_id = p_place_id and move_to_email is not null;
    delete from public.place_handovers where place_id = p_place_id and move_to_email is null;
    return jsonb_build_object('ok', true, 'code', 'open');
  end if;

  -- Bids, then the sale lock: the order commerce_account_terminate takes, so
  -- no sale lands between the amount read here and the close.
  perform 1 from public.wallet_bids b
    where b.status in ('live', 'accepting')
      and exists (select 1 from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = p_place_id)
    order by b.id for update;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  for r in
    select b.id from public.wallet_bids b
      join public.wallet_bid_places k on k.bid_id = b.id and k.place_id = p_place_id
     where b.status = 'live' order by b.id
  loop
    if exists (select 1 from public.wallet_bid_places k where k.bid_id = r.id and k.place_id <> p_place_id) then
      delete from public.wallet_bid_places where bid_id = r.id and place_id = p_place_id;
    else
      update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now() where id = r.id;
    end if;
  end loop;

  v_state := public.commerce_account_state(p_place_id, p_livemode);
  -- Null for a place that never had a Commerce account.
  v_status := v_state ->> 'status';
  v_owed := case when coalesce(v_status, 'settled') = 'settled' then 0
                 else coalesce((v_state ->> 'owed_cents')::bigint, 0) end;
  v_currency := v_state ->> 'currency';
  -- The state reads the place's currency of today. Credit sold in another one
  -- is owed just the same (commerce_account_terminate: other_currency).
  if v_owed = 0 then
    select e.currency, sum(e.amount_cents) into v_currency, v_owed
      from public.wallet_entries e
     where e.commerce_account_id = internal.commerce_account_open_id(p_place_id) and e.livemode = p_livemode
     group by e.currency having sum(e.amount_cents) > 0
     order by e.currency limit 1;
    v_owed := coalesce(v_owed, 0);
    v_currency := coalesce(v_currency, v_state ->> 'currency');
  end if;
  -- Commerce first (MESITA-7658): the place stays while its Commerce account
  -- is open and signed, owes, has money in flight, or ended and is not settled.
  if v_owed > 0 or v_state ->> 'in_flight' is not null
     or v_status in ('payment_due', 'in_collection', 'clearing')
     or (v_status = 'open' and coalesce((v_state ->> 'signed')::boolean, false)) then
    insert into public.place_handovers (place_id, owner_id, closing_at)
    values (p_place_id, p_owner, now())
    on conflict (place_id) do update
      set closing_at = coalesce(public.place_handovers.closing_at, now()), move_to_email = null, move_at = null;
    return jsonb_build_object('ok', true, 'code', 'closing', 'owed_cents', v_owed, 'currency', v_currency,
                              'commerce', coalesce(v_status, 'open'));
  end if;

  update public.place_invites set revoked_at = now()
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  update public.place_join_requests set status = 'expired', decided_at = now()
   where place_id = p_place_id and status = 'waiting';
  -- The trigger place_members_handover ends the place's handover with its owner.
  update public.place_members set revoked_at = now(), revoked_by = p_by, updated_at = now()
   where place_id = p_place_id and revoked_at is null;
  return jsonb_build_object('ok', true, 'code', 'removed');
end;
$function$;
revoke all on function public.place_close(uuid, uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.place_close(uuid, uuid, text, boolean, text) to service_role;
comment on function public.place_close(uuid, uuid, text, boolean, text) is
  'MESITA-7447, MESITA-7658: its owner takes a place out. It leaves at once with no Commerce account, a settled one, or an open one never signed that owes nothing. Otherwise it is Closing (code closing, with owed_cents, currency and commerce, the account''s status): the Commerce account ends first. cancel keeps the place.';

-- ── 2. The threshold and the flag ───────────────────────────────────────────

create or replace function internal.place_signal_threshold()
 returns table (guests integer, days integer)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  -- The cast sits in THEN, so it only runs on digits. The console refuses a
  -- value out of range; one written another way is clamped.
  select case when (m ->> 'closure_report_guests') ~ '^[0-9]{1,3}$'
              then least(greatest((m ->> 'closure_report_guests')::integer, 1), 50) else 3 end,
         case when (m ->> 'closure_report_days') ~ '^[0-9]{1,3}$'
              then least(greatest((m ->> 'closure_report_days')::integer, 1), 365) else 30 end
    from (select coalesce((select c.money_config from public.app_config c where c.id = 1), '{}'::jsonb) as m) x;
$function$;
revoke all on function internal.place_signal_threshold() from public, anon, authenticated;

create or replace function internal.place_signal_notice_on()
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce((select (c.feature_flags -> 'place_signal_notice') = 'true'::jsonb from public.app_config c where c.id = 1), false);
$function$;
revoke all on function internal.place_signal_notice_on() from public, anon, authenticated;

-- ── 3. What the owner was told, and what they answered ──────────────────────

create table public.place_signal_notices (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  signal text not null check (signal in ('closed', 'credits')),
  -- The owner it was sent to; kept when their account goes.
  owner_id uuid,
  guests integer not null check (guests >= 1),
  sent_at timestamptz not null default now(),
  answered_open_at timestamptz,
  answered_by uuid
);
alter table public.place_signal_notices enable row level security;
revoke all on table public.place_signal_notices from public, anon, authenticated;
grant select, insert, update on table public.place_signal_notices to service_role;
create index place_signal_notices_place_idx on public.place_signal_notices (place_id, signal, sent_at desc);
comment on table public.place_signal_notices is
  'MESITA-7658: one row each time a place''s owner was told guests reported it closed or refusing their credit, and when someone at the place answered that it is open. Written only while the flag place_signal_notice is on. EF-only.';

-- The list as it stands plus one, so a kind another migration added stays.
do $kinds$
declare
  v_def text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = 'public.consumer_notifications'::regclass and conname = 'consumer_notifications_kind_check');
begin
  if coalesce(v_def, '') like '%''place_reported''::text%' then
    return;
  end if;
  if coalesce(v_def, '') not like '%''bids_open''::text%' then
    raise exception 'MESITA-7658: consumer_notifications_kind_check no longer reads the known way';
  end if;
  alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
  execute 'alter table public.consumer_notifications add constraint consumer_notifications_kind_check '
    || replace(v_def, '''bids_open''::text', '''bids_open''::text, ''place_reported''::text');
end
$kinds$;

create or replace function public.place_signal_notice(p_place_id uuid, p_signal text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_category text := case p_signal when 'closed' then 'place_closed' when 'credits' then 'credits_not_accepted' end;
  v_guests integer;
  v_days integer;
  v_count integer;
  v_owner uuid;
  v_place public.places%rowtype;
  v_id uuid := gen_random_uuid();
begin
  if p_place_id is null or v_category is null then
    return jsonb_build_object('sent', false, 'code', 'bad_request');
  end if;
  if not internal.place_signal_notice_on() then
    return jsonb_build_object('sent', false, 'code', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtext('place_signal_notice:' || p_place_id::text));
  select t.guests, t.days into v_guests, v_days from internal.place_signal_threshold() t;
  select count(distinct r.consumer_id) into v_count from public.reports r
   where r.place_id = p_place_id and r.category = v_category and r.resolved_at is null
     and r.created_at > now() - make_interval(days => v_days);
  if v_count < v_guests then
    return jsonb_build_object('sent', false, 'code', 'below');
  end if;
  if not exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
    return jsonb_build_object('sent', false, 'code', 'no_account');
  end if;
  -- One notice per place and signal in the window.
  if exists (select 1 from public.place_signal_notices n
              where n.place_id = p_place_id and n.signal = p_signal and n.sent_at > now() - make_interval(days => v_days)) then
    return jsonb_build_object('sent', false, 'code', 'already');
  end if;
  select * into v_place from public.places where id = p_place_id;
  v_owner := internal.place_owner(p_place_id);
  if v_owner is null or v_place.closed_at is not null or v_place.status::text = 'archived'
     or not exists (select 1 from public.consumers c where c.id = v_owner and c.deleted_at is null) then
    return jsonb_build_object('sent', false, 'code', 'no_owner');
  end if;
  insert into public.place_signal_notices (id, place_id, signal, owner_id, guests) values (v_id, p_place_id, p_signal, v_owner, v_count);
  insert into public.consumer_notifications (consumer_id, kind, payload)
  values (v_owner, 'place_reported', jsonb_strip_nulls(jsonb_build_object(
    'key', v_id::text, 'place_id', p_place_id, 'signal', p_signal,
    'place_name', nullif(nullif(btrim(v_place.name), ''), '(unnamed)'),
    'place_photo_url', nullif(v_place.photos[1], ''))));
  return jsonb_build_object('sent', true, 'code', 'sent', 'notice_id', v_id);
end;
$function$;
revoke all on function public.place_signal_notice(uuid, text) from public, anon, authenticated;
grant execute on function public.place_signal_notice(uuid, text) to service_role;
comment on function public.place_signal_notice(uuid, text) is
  'MESITA-7658: after a guest''s report, tells the place''s owner once (a place_reported row in Me › Notifications) when distinct guests with a waiting report of that kind reach the threshold. Nothing while the flag place_signal_notice is off. Codes: off, below, no_account, already, no_owner, sent.';

create or replace function public.place_signal_answer(p_place_id uuid, p_by uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_n integer;
begin
  if p_place_id is null or p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  update public.place_signal_notices set answered_open_at = now(), answered_by = p_by
   where place_id = p_place_id and answered_open_at is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'answered', v_n);
end;
$function$;
revoke all on function public.place_signal_answer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.place_signal_answer(uuid, uuid) to service_role;
comment on function public.place_signal_answer(uuid, uuid) is
  'MESITA-7658: someone who runs the place answers "we are open" to the notices it was sent. It changes nothing else: staff read the answer on Admin › Approvals › Signals.';

-- ── 4. The review list ──────────────────────────────────────────────────────

create or replace function public.admin_place_signals(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with t as (select guests, days from internal.place_signal_threshold()),
  rep as (
    select r.place_id,
           (count(distinct r.consumer_id) filter (where r.category = 'place_closed'))::integer as closed_guests,
           min(r.created_at) filter (where r.category = 'place_closed') as closed_since,
           (count(distinct r.consumer_id) filter (where r.category = 'credits_not_accepted'))::integer as credit_guests,
           min(r.created_at) filter (where r.category = 'credits_not_accepted') as credit_since
      from public.reports r, t
     where r.category in ('place_closed', 'credits_not_accepted') and r.resolved_at is null and r.place_id is not null
       and r.created_at > now() - make_interval(days => t.days)
     group by 1
  ),
  seen as (
    select p.id, p.name, p.business_status, p.status::text as place_status,
           coalesce(r.closed_guests, 0) as closed_guests, r.closed_since,
           coalesce(r.credit_guests, 0) as credit_guests, r.credit_since,
           public.commerce_account_state(p.id, p_livemode) as s,
           coalesce(ps.admin_vouchers_off, false) as vouchers_off, coalesce(ps.admin_pay_off, false) as pay_off,
           (select jsonb_build_object('sent_at', n.sent_at, 'signal', n.signal, 'answered_open_at', n.answered_open_at)
              from public.place_signal_notices n where n.place_id = p.id order by n.sent_at desc limit 1) as notice
      from public.places p
      left join rep r on r.place_id = p.id
      left join public.place_settings ps on ps.place_id = p.id
     where p.status::text <> 'archived' and p.closed_at is null
       and exists (select 1 from public.commerce_accounts a where a.place_id = p.id)
       and (r.place_id is not null or p.business_status in ('CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY'))
  )
  select jsonb_build_object(
    'threshold', (select jsonb_build_object('guests', guests, 'days', days) from t),
    'notice_on', internal.place_signal_notice_on(),
    'places', coalesce((select jsonb_agg(jsonb_build_object(
        'place_id', id, 'place_name', name, 'google', business_status, 'place_status', place_status,
        'closed_guests', closed_guests, 'closed_since', closed_since,
        'credit_guests', credit_guests, 'credit_since', credit_since,
        'over', greatest(closed_guests, credit_guests) >= (select guests from t),
        'currency', s ->> 'currency',
        'owed_cents', case when s ->> 'status' = 'settled' then 0 else coalesce((s ->> 'owed_cents')::bigint, 0) end,
        'guests_holding', coalesce((s ->> 'guests')::integer, 0),
        'commerce', s ->> 'status', 'commerce_number', (s ->> 'number')::integer,
        'signed', coalesce((s ->> 'signed')::boolean, false),
        'vouchers_off', vouchers_off, 'pay_off', pay_off, 'notice', notice)
        order by greatest(closed_guests, credit_guests) desc, name, id) from seen), '[]'::jsonb));
$function$;
revoke all on function public.admin_place_signals(boolean) from public, anon, authenticated;
grant execute on function public.admin_place_signals(boolean) to service_role;
comment on function public.admin_place_signals(boolean) is
  'MESITA-7658: Admin › Approvals › Signals. Every place with a Commerce account, not closed by Mesita, that distinct guests reported closed or refusing their credit inside the window (waiting reports only), or that Google calls closed: the counts and since when, what its guests hold, its Commerce account''s status, Mesita''s two switches, and the last notice its owner got. Reads only.';
