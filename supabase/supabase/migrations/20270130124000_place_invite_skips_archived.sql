-- MESITA-6604: an invite to a deleted place is never taken. Deleting a place
-- (admin-place-delete) archives it and revokes its team; it now revokes its
-- open invites too, and place_invite_accept also skips any invite whose place
-- is archived, so a deleted place keeps no owner and no editor (MESITA-6184).
-- The skipped invite is left open, not spent. Body otherwise as in
-- 20270126095900.

CREATE OR REPLACE FUNCTION public.place_invite_accept(p_email text, p_consumer_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_inv record;
  v_count integer := 0;
begin
  for v_inv in
    select i.id, i.place_id from public.place_invites i
      join public.places p on p.id = i.place_id
     where i.email = lower(btrim(p_email)) and i.accepted_at is null and i.revoked_at is null
       and i.created_at > now() - interval '14 days'
       and p.status is distinct from 'archived'
  loop
    perform pg_advisory_xact_lock(hashtext('place_verification:' || v_inv.place_id::text));
    -- Archived while we waited for the lock: skip it, like any archived place.
    if exists (select 1 from public.places where id = v_inv.place_id and status = 'archived') then
      continue;
    end if;
    -- Already on the team (any role): the invite is spent, nothing changes.
    if not exists (
      select 1 from public.place_members
       where place_id = v_inv.place_id and consumer_id = p_consumer_id and revoked_at is null
    ) then
      insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
      values (v_inv.place_id, p_consumer_id, 'invite', 'infinity'::timestamptz, 'editor', 'Invited by the owner');
    end if;
    update public.place_invites set accepted_at = now(), accepted_by = p_consumer_id where id = v_inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
