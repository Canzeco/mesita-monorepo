-- MESITA-5891 — Realtime is safe to switch on: its helpers live off the public
-- API, the triggers open no subtransaction while the flag is off, and the
-- database can say whether a Realtime message would be kept today.
--
--   · internal.realtime_flag_on(), internal.realtime_tell_guest(uuid, text,
--     uuid) and internal.ticket_stored_final(text, text) replace their public
--     twins (20270126092400_realtime_guest_balance.sql,
--     20270125140300_ticket_final_status.sql). Only the database calls them:
--     no Edge Function, no client (supabase/functions has no rpc to them).
--     Schema internal is not exposed by PostgREST, and only service_role holds
--     USAGE on it (20261204220000_sweep_internal_indexes.sql).
--   · Every caller moves to the internal names in this same file, then the
--     public twins are dropped: internal.realtime_announce_guest_change,
--     internal.realtime_announce_notification,
--     internal.place_activity_announce_feed and
--     internal.ticket_refuse_final_move.
--   · internal.realtime_announce_guest_change reads the flag BEFORE its
--     exception block: with the flag off, a wallet_entries insert opens no
--     subtransaction. internal.realtime_announce_notification has no
--     exception block any more: realtime_tell_guest never raises (it catches
--     its own), and the flag read is a plain select. The feed trigger reads
--     the flag through the same reader, before its block.
--   · internal.realtime_partition_ready(timestamptz): whether
--     realtime.messages has a partition for that moment's day (UTC).
--     realtime.send writes into the day's partition and, with none, drops the
--     message with a warning. Realtime makes the partitions itself (its
--     tenant connection makes a few days around today); the migration role
--     does not own realtime.messages and cannot make them. The flag turn-on
--     check list (Docs › Apps › Realtime) reads this for today and tomorrow.
--
-- Safe on live data: functions only (create or replace, then drop the old
-- names once nothing calls them), no row changes, triggers untouched (they
-- name the same internal trigger functions). Idempotent: drop if exists.

-- ━━━ The flag ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.realtime_flag_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(
    (select (c.feature_flags -> 'realtime') = 'true'::jsonb
       from public.app_config c
      where c.id = 1),
    false);
$function$;

comment on function internal.realtime_flag_on() is
  'MESITA-5803, MESITA-5891: the feature flag `realtime` as the database reads it, the same rule as _shared/core/flags.ts (on only for the boolean true; a missing row or key is off).';

revoke all on function internal.realtime_flag_on() from public, anon, authenticated;
grant execute on function internal.realtime_flag_on() to service_role;

-- ━━━ The one database publisher to a guest's topic ━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.realtime_tell_guest(p_consumer uuid, p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  if p_consumer is null or p_id is null
     or p_kind is null or p_kind !~ '^[a-z][a-z0-9_]{0,39}$' then
    return;
  end if;
  if not internal.realtime_flag_on() then
    return;
  end if;
  -- `id` is always set: realtime.send stamps a random one on a payload
  -- without it, and the guest app reads `id` as the changed row.
  perform realtime.send(
    jsonb_build_object('kind', p_kind, 'id', lower(p_id::text)),
    'change',
    'user:' || lower(p_consumer::text),
    true);
exception when others then
  raise warning '[realtime] guest % not told (%): %', p_consumer, p_kind, sqlerrm;
end
$function$;

comment on function internal.realtime_tell_guest(uuid, text, uuid) is
  'MESITA-5803, MESITA-5891: one { kind, id } nudge on the guest''s private topic user:<id>, event "change" (the same shape as _shared/core/realtime.ts publishToUser). Only with the flag `realtime` on; never raises.';

revoke all on function internal.realtime_tell_guest(uuid, text, uuid) from public, anon, authenticated;
grant execute on function internal.realtime_tell_guest(uuid, text, uuid) to service_role;

-- ━━━ Would a message be kept? ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.realtime_partition_ready(p_at timestamptz default now())
returns boolean
language sql
stable
set search_path = pg_catalog
as $function$
  select exists (
    select 1
      from pg_catalog.pg_inherits i
      join pg_catalog.pg_class c on c.oid = i.inhrelid
     where i.inhparent = 'realtime.messages'::regclass
       and c.relname = 'messages_' || to_char((p_at at time zone 'utc')::date, 'YYYY_MM_DD'));
$function$;

comment on function internal.realtime_partition_ready(timestamptz) is
  'MESITA-5891: whether realtime.messages has the partition (messages_YYYY_MM_DD, made by Realtime) for that moment''s UTC day. Without it realtime.send drops the message. The flag turn-on check list reads it for today and tomorrow.';

revoke all on function internal.realtime_partition_ready(timestamptz) from public, anon, authenticated;
grant execute on function internal.realtime_partition_ready(timestamptz) to service_role;

-- ━━━ The triggers' functions, on the internal names ━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.realtime_announce_guest_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  r record;
begin
  -- The flag first, outside the block: off, no subtransaction is opened.
  if not internal.realtime_flag_on() then
    return null;
  end if;

  begin
    if tg_table_name = 'wallet_entries' then
      -- One event per guest and place, however many rows the statement wrote.
      for r in
        select distinct n.consumer_id, n.place_id
          from new_rows n
         where n.consumer_id is not null
      loop
        perform internal.realtime_tell_guest(r.consumer_id, 'balance', r.place_id);
      end loop;

    elsif tg_table_name = 'wallet_purchases' then
      perform internal.realtime_tell_guest(new.consumer_id, 'purchase', new.id);

    elsif tg_table_name = 'consumer_notifications' then
      -- Pending credit turned Available: no entry is written at that moment,
      -- the settle cron's credit_ready row is the sign.
      if new.kind = 'credit_ready'
         and (new.payload ->> 'place_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        perform internal.realtime_tell_guest(new.consumer_id, 'balance', (new.payload ->> 'place_id')::uuid);
      end if;
    end if;
  exception when others then
    raise warning '[realtime] % announce failed: %', tg_table_name, sqlerrm;
  end;

  return null;
end
$function$;

comment on function internal.realtime_announce_guest_change() is
  'MESITA-5803, MESITA-5891: tells the guest''s topic that their balance at a place (wallet_entries insert, credit_ready notification) or a voucher purchase (status change) changed. A nudge with no amount; reads the flag before opening a subtransaction; never fails the write.';

revoke all on function internal.realtime_announce_guest_change() from public, anon, authenticated;

create or replace function internal.realtime_announce_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  r record;
begin
  if not internal.realtime_flag_on() then
    return null;
  end if;

  -- No exception block: realtime_tell_guest never raises.
  for r in
    select distinct on (n.consumer_id) n.consumer_id, n.id
      from new_rows n
     where n.consumer_id is not null
     order by n.consumer_id, n.created_at desc, n.id
  loop
    perform internal.realtime_tell_guest(r.consumer_id, 'notification', r.id);
  end loop;

  return null;
end
$function$;

comment on function internal.realtime_announce_notification() is
  'MESITA-5794, MESITA-5891: tells each guest who got a consumer_notifications row in this statement { kind: "notification", id } on their topic user:<id>, so the badge counts it at once. No kind, amount or text; only with the flag `realtime` on; never fails the write.';

revoke all on function internal.realtime_announce_notification() from public, anon, authenticated;

create or replace function internal.place_activity_announce_feed()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.kind <> 'saved' or new.quiet then
    return null;
  end if;
  -- An update that changes nothing the feed shows: no new post.
  if tg_op = 'UPDATE'
     and old.kind = 'saved'
     and not old.quiet
     and old.created_at = new.created_at then
    return null;
  end if;
  -- The flag first, outside the block: off, no subtransaction is opened.
  if not internal.realtime_flag_on() then
    return null;
  end if;

  begin
    if not exists (
      select 1
        from public.consumers c
       where c.id = new.consumer_id
         and c.deleted_at is null
         and public.consumer_social_level(c) <> 'private'
    ) then
      return null;
    end if;

    perform internal.realtime_feed_send(new.place_id);
  exception when others then
    raise warning '[realtime] feed not announced: %', sqlerrm;
  end;
  return null;
end
$function$;

comment on function internal.place_activity_announce_feed() is
  'MESITA-5798, MESITA-5891: a like the Social feed shows (saved, not quiet, by a member who is not deleted or private) announces { kind: feed, id: place } on the Realtime topic feed:all, only while the realtime flag is on. Never fails the write.';

revoke execute on function internal.place_activity_announce_feed() from public, anon, authenticated;

-- ━━━ Is a stored ticket status final? ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.ticket_stored_final(p_type text, p_status text)
returns boolean language sql immutable set search_path = public as $$
  select case p_type
    when 'visit' then p_status in ('paid', 'cancelled', 'expired')
    when 'voucher' then p_status in ('failed', 'expired', 'refunded')
    when 'gift' then p_status in ('claimed', 'taken_back')
  end
$$;

comment on function internal.ticket_stored_final(text, text) is
  'MESITA-5547, MESITA-5891: is this stored status final for this ticket type? Null for a type with no table here. Read by internal.ticket_refuse_final_move.';

revoke all on function internal.ticket_stored_final(text, text) from public, anon, authenticated;
grant execute on function internal.ticket_stored_final(text, text) to service_role;

create or replace function internal.ticket_refuse_final_move()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_type text := tg_argv[0];
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if internal.ticket_stored_final(v_type, old.status) is not false then
    -- The one door: a payment Stripe completed late.
    if v_type = 'voucher' and old.status in ('failed', 'expired') and new.status = 'paid' then
      return new;
    end if;
    raise exception 'ticket_final_status: a % ticket stored as % is final and cannot become %',
      v_type, old.status, new.status
      using errcode = 'check_violation', table = tg_table_name, column = 'status';
  end if;
  return new;
end
$$;

revoke all on function internal.ticket_refuse_final_move() from public, anon, authenticated;

-- ━━━ The public twins go: nothing calls them now ━━━━━━━━━━━━━━━━━━━━━━━━━━━━

drop function if exists public.realtime_tell_guest(uuid, text, uuid);
-- contract-drop-ok: unused no function calls it: flags.ts on base names it only in a description string, no rpc
drop function if exists public.realtime_flag_on();
drop function if exists public.ticket_stored_final(text, text);
