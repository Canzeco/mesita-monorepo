-- MESITA-6164 — a place owner cannot leave into an ownerless team.
--
-- business-place-leave read the team, then revoked the caller's row, in two
-- calls. An owner with no editor passed the check while an invite was open (or
-- being accepted), and left a place with no owner. place_member_leave does the
-- check and the revoke in one transaction under the same per-place advisory
-- lock place_invite_accept and place_verification_approve take, so an
-- acceptance and a leave cannot interleave.
--
-- Returns 'left' | 'transfer_first' | 'not_found'. A sole owner (no other live
-- member) leaves and the open invites of the place are revoked with them: an
-- invite into a place no one owns would make an editor the only member.
-- Service role only (EF-only, like the other team RPCs).

create or replace function public.place_member_leave(p_place_id uuid, p_consumer_id uuid)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_role text;
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  select id, role into v_id, v_role
    from public.place_members
   where place_id = p_place_id and consumer_id = p_consumer_id and revoked_at is null;
  if v_id is null then
    return 'not_found';
  end if;

  if v_role = 'owner' then
    if exists (
      select 1 from public.place_members
       where place_id = p_place_id and consumer_id <> p_consumer_id and revoked_at is null
    ) then
      return 'transfer_first';
    end if;
    update public.place_invites set revoked_at = now()
     where place_id = p_place_id and accepted_at is null and revoked_at is null;
  end if;

  update public.place_members
     set revoked_at = now(), revoked_by = 'self', updated_at = now()
   where id = v_id;
  return 'left';
end;
$function$;

revoke all on function public.place_member_leave(uuid, uuid) from public, anon, authenticated;
grant execute on function public.place_member_leave(uuid, uuid) to service_role;
