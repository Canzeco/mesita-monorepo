-- MESITA-5803 — a guest's credit balance at a place updates live, and the
-- voucher purchase screen waits for an event instead of polling.
--
-- The guest's private topic `user:<auth user id>` (MESITA-5700) now carries
-- two nudges written by the database itself, so every writer of the money
-- (the Stripe webhooks, the settle cron, a gift, a refund, a pay) is covered
-- without one publish call per writer:
--
--   { kind: "balance",  id: <place id> }     the guest's balance at that
--        place changed: a wallet_entries row was written for them (one event
--        per guest and place per statement), or the settle cron wrote the
--        credit_ready notification because Pending credit turned Available
--        (that moment writes no entry).
--   { kind: "purchase", id: <purchase id> }  a voucher purchase changed
--        status (credited, failed, expired, under review, refunded).
--
-- An event is a nudge, never data: no amount, no status. The screen re-reads
-- through its Edge Function and the server's answer decides (a purchase under
-- review still reads `processing`, MESITA-5645).
--
-- realtime.send writes a row to realtime.messages in the writer's own
-- transaction; Realtime broadcasts it from the WAL, so a rolled-back write
-- announces nothing. realtime.send never raises (it turns any failure into a
-- warning), and the helper below catches the rest: an announcement can never
-- fail the money write that caused it.
--
-- Behind the feature flag `realtime` (app_config.feature_flags, read the way
-- _shared/core/flags.ts reads it: on only for the boolean true). Off, nothing
-- is written to realtime.messages.
--
-- Additive and idempotent: three functions (create or replace; the trigger
-- function lives in schema internal, MESITA-5454) and three AFTER triggers
-- (dropped and created). No row changes, no table opened.

-- ━━━ The flag ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.realtime_flag_on()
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

comment on function public.realtime_flag_on() is
  'MESITA-5803: the feature flag `realtime` as the database reads it, the same rule as _shared/core/flags.ts (on only for the boolean true; a missing row or key is off).';

revoke all on function public.realtime_flag_on() from public, anon, authenticated;
grant execute on function public.realtime_flag_on() to service_role;

-- ━━━ The one database publisher to a guest's topic ━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.realtime_tell_guest(p_consumer uuid, p_kind text, p_id uuid)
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
  if not public.realtime_flag_on() then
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

comment on function public.realtime_tell_guest(uuid, text, uuid) is
  'MESITA-5803: one { kind, id } nudge on the guest''s private topic user:<id>, event "change" (the same shape as _shared/core/realtime.ts publishToUser). Only with the flag `realtime` on; never raises.';

revoke all on function public.realtime_tell_guest(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.realtime_tell_guest(uuid, text, uuid) to service_role;

-- ━━━ The triggers ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.realtime_announce_guest_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  r record;
begin
  if not public.realtime_flag_on() then
    return null;
  end if;

  if tg_table_name = 'wallet_entries' then
    -- One event per guest and place, however many rows the statement wrote.
    for r in
      select distinct n.consumer_id, n.place_id
        from new_rows n
       where n.consumer_id is not null
    loop
      perform public.realtime_tell_guest(r.consumer_id, 'balance', r.place_id);
    end loop;

  elsif tg_table_name = 'wallet_purchases' then
    perform public.realtime_tell_guest(new.consumer_id, 'purchase', new.id);

  elsif tg_table_name = 'consumer_notifications' then
    -- Pending credit turned Available: no entry is written at that moment,
    -- the settle cron's credit_ready row is the sign.
    if new.kind = 'credit_ready'
       and (new.payload ->> 'place_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform public.realtime_tell_guest(new.consumer_id, 'balance', (new.payload ->> 'place_id')::uuid);
    end if;
  end if;

  return null;
exception when others then
  raise warning '[realtime] % announce failed: %', tg_table_name, sqlerrm;
  return null;
end
$function$;

comment on function internal.realtime_announce_guest_change() is
  'MESITA-5803: tells the guest''s topic that their balance at a place (wallet_entries insert, credit_ready notification) or a voucher purchase (status change) changed. A nudge with no amount; never fails the write.';

revoke all on function internal.realtime_announce_guest_change() from public, anon, authenticated;

drop trigger if exists wallet_entries_realtime_balance on public.wallet_entries;
create trigger wallet_entries_realtime_balance
  after insert on public.wallet_entries
  referencing new table as new_rows
  for each statement
  execute function internal.realtime_announce_guest_change();

drop trigger if exists wallet_purchases_realtime_status on public.wallet_purchases;
create trigger wallet_purchases_realtime_status
  after update of status on public.wallet_purchases
  for each row
  when (old.status is distinct from new.status)
  execute function internal.realtime_announce_guest_change();

drop trigger if exists consumer_notifications_realtime_balance on public.consumer_notifications;
create trigger consumer_notifications_realtime_balance
  after insert on public.consumer_notifications
  for each row
  when (new.kind = 'credit_ready')
  execute function internal.realtime_announce_guest_change();
