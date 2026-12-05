-- MESITA-5798 — the Social feeds hear a new post live, and load it when the
-- guest asks.
--
-- One shared private Broadcast topic, `feed:all`, beside each guest's
-- (`user:<id>`, MESITA-5700) and each place's (`place:<id>`, MESITA-5806).
-- When a like that the feed shows is written, the database announces
-- { kind: "feed", id: <place id> } on it. The web app joins it while Home ›
-- Social or a place's Social tab is open and raises "N new posts"; the posts
-- themselves are read through consumer-activity-list when the guest taps or
-- reloads, and that read applies every rule (blocks, the Area circle, the
-- privacy gate). The event names no person.
--
--   · internal.place_activity_announce_feed(): AFTER INSERT OR UPDATE trigger on
--     place_activity. It announces only what place_activity_feed would show
--     as a new row: kind 'saved', not quiet, by a member who is not deleted
--     and whose consumer_social_level is not 'private'. An update announces
--     only when the row becomes newly shown (a re-like moves created_at, or a
--     quiet like turns loud). Views are not announced: every open of a place
--     is a view, and the feed's views stay for the next load to show.
--   · Only while the feature flag `realtime` is on
--     (app_config.feature_flags, the same reader rule as
--     _shared/core/flags.ts: on only when the key holds true).
--   · It never fails the like: realtime.send already swallows its own error,
--     and this function catches anything else and raises a warning.
--   · SELECT policy on realtime.messages: any authenticated client may join
--     `feed:all`, broadcast only. An anonymous client joins nothing.
--   · No INSERT policy: clients never send. The trigger is the only
--     publisher (security definer; realtime.send writes the message row).
--
-- Additive and idempotent: two functions (create or replace), one trigger
-- (dropped and created), one policy created only when it is not there. No
-- row changes; no public table opened.

-- The one send: { kind: "feed", id: <place id> } on feed:all, privately,
-- under the event name every topic carries ("change", USER_EVENT in
-- _shared/core/realtime.ts). Its own function so the trigger's rules can be
-- tested without a realtime.messages partition for today.
create or replace function internal.realtime_feed_send(p_place_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  perform realtime.send(
    jsonb_build_object('kind', 'feed', 'id', p_place_id),
    'change',
    'feed:all',
    true
  );
end
$function$;

comment on function internal.realtime_feed_send(uuid) is
  'MESITA-5798: announce { kind: feed, id: place } on the Realtime topic feed:all. Called only by place_activity_announce_feed.';

revoke execute on function internal.realtime_feed_send(uuid) from public, anon, authenticated;

create or replace function internal.place_activity_announce_feed()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_on boolean;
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

  begin
    select coalesce(c.feature_flags -> 'realtime' = 'true'::jsonb, false)
      into v_on
      from public.app_config c
     where c.id = 1;
    if not coalesce(v_on, false) then
      return null;
    end if;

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
  'MESITA-5798: a like the Social feed shows (saved, not quiet, by a member who is not deleted or private) announces { kind: feed, id: place } on the Realtime topic feed:all, only while the realtime flag is on. Never fails the write.';

revoke execute on function internal.place_activity_announce_feed() from public, anon, authenticated;

drop trigger if exists place_activity_to_feed on public.place_activity;
create trigger place_activity_to_feed
  after insert or update on public.place_activity
  for each row
  execute function internal.place_activity_announce_feed();

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'realtime'
       and tablename = 'messages'
       and policyname = 'a signed-in guest hears the feed topic'
  ) then
    create policy "a signed-in guest hears the feed topic"
      on realtime.messages
      for select
      to authenticated
      using (
        extension = 'broadcast'
        and realtime.topic() = 'feed:all'
        and (select auth.uid()) is not null
      );
  end if;
end
$$;
