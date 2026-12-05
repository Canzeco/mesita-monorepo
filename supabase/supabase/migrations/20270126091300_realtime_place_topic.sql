-- MESITA-5806 — a place's own people hear its Realtime topic, and nobody else.
--
-- Beside each guest's topic (`user:<id>`, MESITA-5700) every place gets one
-- private Broadcast topic, `place:<place id>`. The Business Console opens it
-- for the place whose pages are open, and Monitor re-reads its list when an
-- event arrives (a voucher credited or refunded, a bill opened, paid or
-- ended). The event is a nudge, { kind, id }: no amount, no guest.
--
--   · public.realtime_place_listener(topic): true when the caller may join
--     that place topic: a live place_members row for auth.uid() (revoked_at
--     null, expires_at in the future or 'infinity'), or Mesita staff
--     (public.is_super_admin(), the same two doors as the console's
--     place-access.ts). Security definer: place_members is EF-only (RLS on,
--     no policy), so the policy cannot read it as the joining user. A member
--     who is removed stops being admitted at the next join.
--   · SELECT policy on realtime.messages, authenticated only, broadcast only,
--     for topics that start `place:` and pass that check. An anonymous client
--     holds no policy and joins nothing.
--   · No INSERT policy: clients never send. The only publisher is the server
--     (_shared/core/realtime.ts publishToPlace, with the service key), and
--     only while the feature flag `realtime` is on.
--
-- Additive and idempotent: one function (create or replace) and one policy
-- created only when it is not there. No row changes; no public table opened.

create or replace function public.realtime_place_listener(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_place uuid;
begin
  -- The shape first, so a topic that is not place:<uuid> never reaches the cast.
  if p_topic is null
     or p_topic !~ '^place:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or auth.uid() is null then
    return false;
  end if;
  v_place := substr(p_topic, 7)::uuid;
  return exists (
           select 1
             from public.place_members pm
            where pm.place_id = v_place
              and pm.consumer_id = auth.uid()
              and pm.revoked_at is null
              and pm.expires_at > now()
         )
      or public.is_super_admin();
end
$function$;

comment on function public.realtime_place_listener(text) is
  'MESITA-5806: may the caller join the Realtime topic place:<id>? A live place_members row or Mesita staff. Read by the policy on realtime.messages.';

revoke execute on function public.realtime_place_listener(text) from public, anon;
grant execute on function public.realtime_place_listener(text) to authenticated, service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'realtime'
       and tablename = 'messages'
       and policyname = 'a place''s people hear its topic'
  ) then
    create policy "a place's people hear its topic"
      on realtime.messages
      for select
      to authenticated
      using (
        extension = 'broadcast'
        and realtime.topic() like 'place:%'
        and (select public.realtime_place_listener(realtime.topic()))
      );
  end if;
end
$$;
