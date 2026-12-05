-- MESITA-5794 — the notification badge counts a new notification the moment
-- it is written, with no reload.
--
-- Every writer of a consumer_notifications row tells the guest's private
-- topic `user:<auth user id>` (MESITA-5700) once the row is written:
--
--   { kind: "notification", id: <notification id> }
--
-- One AFTER INSERT trigger on the table is the one place that publishes, so
-- every writer is covered with no publish call of its own: the TypeScript
-- writers (insertConsumerNotification for reservation outcomes, the bill's
-- ticket_ended row in _shared/bills/pay-bill.ts, the credit pushes) and the
-- SQL writers (wallet_notify_ready_credit, the purchase-credited
-- credit_arrived writer), and any writer added later. It goes through
-- public.realtime_tell_guest (MESITA-5803), the one database publisher to a
-- guest's topic: the same topic, the same event "change", the same flag
-- `realtime`, and it never raises.
--
-- A nudge, never data: no kind of notification, no amount, no text. The web
-- app's badge re-reads its count through consumer-notifications-list; the
-- open list on Me › Notifications is not re-rendered (it loads on open and on
-- reload).
--
-- One event per guest per statement: a writer that inserts many rows at once
-- (the settle cron's credit_ready rows) sends each guest one nudge, carrying
-- one of that guest's new rows' ids. An insert that writes nothing (ON
-- CONFLICT DO NOTHING on a repeated key) sends nothing.
--
-- realtime.send writes into realtime.messages in the writer's transaction, so
-- a rolled-back insert announces nothing.
--
-- Additive and idempotent: one function (create or replace, in schema
-- internal, MESITA-5454) and one AFTER trigger (dropped and created). No row
-- changes; the existing credit_ready balance trigger stays as it is.

create or replace function internal.realtime_announce_notification()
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

  for r in
    select distinct on (n.consumer_id) n.consumer_id, n.id
      from new_rows n
     where n.consumer_id is not null
     order by n.consumer_id, n.created_at desc, n.id
  loop
    perform public.realtime_tell_guest(r.consumer_id, 'notification', r.id);
  end loop;

  return null;
exception when others then
  raise warning '[realtime] notification announce failed: %', sqlerrm;
  return null;
end
$function$;

comment on function internal.realtime_announce_notification() is
  'MESITA-5794: tells each guest who got a consumer_notifications row in this statement { kind: "notification", id } on their topic user:<id>, so the badge counts it at once. No kind, amount or text; only with the flag `realtime` on; never fails the write.';

revoke all on function internal.realtime_announce_notification() from public, anon, authenticated;

drop trigger if exists consumer_notifications_realtime_badge on public.consumer_notifications;
create trigger consumer_notifications_realtime_badge
  after insert on public.consumer_notifications
  referencing new table as new_rows
  for each statement
  execute function internal.realtime_announce_notification();
