-- MESITA-5700 — a signed-in guest hears their own Realtime topic and no other.
--
-- Supabase Realtime comes into the app as Broadcast on private channels
-- (spec L1). Each signed-in guest has one topic, `user:<auth user id>`, and
-- every screen listens on it. Realtime decides who may join a private topic
-- by running the policies on realtime.messages as the joining user, with the
-- topic in realtime.topic(). Until now the table had no policy, so nobody
-- could join any private topic.
--
--   · SELECT, authenticated only: the topic being joined is `user:` followed
--     by the caller's own auth.uid(). A guest cannot join another guest's
--     topic; an anonymous client holds no policy and joins nothing.
--   · No INSERT policy: clients never send. The only publisher is the server
--     (_shared/core/realtime.ts, with the service key), and it publishes only
--     while the feature flag `realtime` is on.
--
-- The flag needs no row here: app_config.feature_flags is `{ "<flag>": true }`
-- and a key that is not stored reads as off (_shared/core/flags.ts), so
-- `realtime` is off until an admin turns it on.
--
-- No public table is opened or published: every public table keeps RLS on
-- with no policy, and the event is a nudge the screen answers by re-reading
-- through its Edge Function.
--
-- Additive and idempotent: one policy on an empty system table, created only
-- when it is not there. No row changes.

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'realtime'
       and tablename = 'messages'
       and policyname = 'a guest hears their own topic'
  ) then
    create policy "a guest hears their own topic"
      on realtime.messages
      for select
      to authenticated
      using (
        extension = 'broadcast'
        and realtime.topic() = 'user:' || (select auth.uid())::text
      );
  end if;
end
$$;
