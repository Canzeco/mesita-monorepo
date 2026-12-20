-- MESITA-7536 — a team is the organization's, always, never one place's (Pato, 2026-12-20).
--
-- 1. place_invite_accept: an accepted invite gives the person one role at every place of the
--    organization, so a place added after the invite went out is not left out. The 14 days, the
--    archived places it skips, the spent invite of someone already on the team and the count it
--    answers are unchanged.
-- 2. place_member_leave is dropped: a person leaves the organization
--    (organization_member_set with no role), never one place.
--
-- Rollback: re-create place_invite_accept (20270201150000) and place_member_leave
--           (20270126095200, with the patch in 20270206190000).

create or replace function public.place_invite_accept(p_email text, p_consumer_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_email constant text := lower(btrim(p_email));
  v_inv record;
  v_org record;
  v_count integer := 0;
begin
  -- Every place this touches first, in one order: the invited ones and the rest of their
  -- organizations. organization_lock below takes each organization's again, already held.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || l.place_id::text))
     from (select i.place_id from public.place_invites i
            where i.email = v_email and i.accepted_at is null and i.revoked_at is null
              and i.created_at > now() - interval '14 days'
           union
           select a.place_id from public.organization_places a
            where a.organization_id in (
              select op.organization_id from public.place_invites i
                join public.organization_places op on op.place_id = i.place_id
               where i.email = v_email and i.accepted_at is null and i.revoked_at is null
                 and i.created_at > now() - interval '14 days')
           order by place_id) l;

  -- The organizations, with the role this person will have at every place of each: the one they
  -- already hold there, else the invite's. The wider one when places disagree.
  for v_org in
    select op.organization_id,
           coalesce(
             (select case when bool_or(m.role = 'editor') then 'editor' else 'viewer' end
                from public.place_members m
                join public.organization_places x on x.place_id = m.place_id
               where x.organization_id = op.organization_id and m.consumer_id = p_consumer_id
                 and m.role <> 'owner' and m.revoked_at is null
              having count(*) > 0),
             case when bool_or(i.role = 'editor') then 'editor' else 'viewer' end) as role,
           o.owner_id = p_consumer_id as owns
      from public.place_invites i
      join public.organization_places op on op.place_id = i.place_id
      join public.organizations o on o.id = op.organization_id
     where i.email = v_email and i.accepted_at is null and i.revoked_at is null
       and i.created_at > now() - interval '14 days'
     group by op.organization_id, o.owner_id
     order by op.organization_id
  loop
    -- Its places changed while we waited: these invites wait for the next sign-in.
    if internal.organization_lock(v_org.organization_id) is null then
      return v_count;
    end if;
    if not v_org.owns then
      perform internal.organization_seats_write(v_org.organization_id, p_consumer_id, v_org.role, 'invite');
    end if;
  end loop;

  for v_inv in
    select i.id, i.place_id, i.role from public.place_invites i
      join public.places p on p.id = i.place_id
     where i.email = v_email and i.accepted_at is null and i.revoked_at is null
       and i.created_at > now() - interval '14 days'
       and p.status is distinct from 'archived'
     order by i.place_id
  loop
    perform pg_advisory_xact_lock(hashtext('place_verification:' || v_inv.place_id::text));
    -- Archived while we waited for the lock: skip it, like any archived place.
    if exists (select 1 from public.places where id = v_inv.place_id and status = 'archived') then
      continue;
    end if;
    -- A place in no organization (nobody owns it) has only its own invite.
    if not exists (
      select 1 from public.place_members
       where place_id = v_inv.place_id and consumer_id = p_consumer_id and revoked_at is null
    ) then
      insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
      values (v_inv.place_id, p_consumer_id, 'invite', 'infinity'::timestamptz, v_inv.role, 'Invited by the owner');
    end if;
    update public.place_invites set accepted_at = now(), accepted_by = p_consumer_id where id = v_inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

drop function public.place_member_leave(uuid, uuid);
