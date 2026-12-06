-- MESITA-6171: a team invite is open for 14 days. place_invite_accept took
-- every open invite for the signing-in email however old it was; now an
-- invite older than 14 days is not taken (business-team-get stops listing it
-- as open the same way). Expiry only: the invite is still taken at sign-in,
-- as MESITA-3120 designed it. Body otherwise as in 20261203100000.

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
    select id, place_id from public.place_invites
     where email = lower(btrim(p_email)) and accepted_at is null and revoked_at is null
       and created_at > now() - interval '14 days'
  loop
    perform pg_advisory_xact_lock(hashtext('place_verification:' || v_inv.place_id::text));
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
