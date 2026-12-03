-- MESITA-5450 4d: the place views go. Since #5403 and #5404 every reader
-- reads places and its 1:1 tables (Edge Functions through
-- _shared/places/place-read.ts, SQL functions by primary key), and nothing
-- writes a view. The pre-split backup goes with them: all 295 places were
-- compared column by column against it at the split and again on live
-- (MESITA-5494), 0 differences.

-- contract-drop-ok: unused no Edge Function reads or writes profiles since #5403 (every reader goes through readPlaces); the base mentions are comments, guards and test fixtures
drop view public.profiles;

-- contract-drop-ok: unused no Edge Function reads or writes place_profiles since #5403; the base mentions are comments, guards and test fixtures
drop view public.place_profiles;

-- contract-drop-ok: unused the payment switches are read and written on place_settings since #5404; the base mentions are comments and guards
drop view public.place_payment_settings;

-- contract-drop-ok: unused a backup nothing reads, verified identical to the split tables (MESITA-5494)
drop table public.place_profiles_5450_backup;

-- ━━━ place_managers is place_members (MESITA-5450 4d) ━━━━━━━━━━━━━━━━━━━━━━━━
-- The owners and editors of a place are its members. The old name stays one
-- deploy as a pass-through view (auto-updatable, so the base functions' reads
-- and writes keep working); 4d's last PR drops it.

-- contract-drop-ok: unused the name stays: place_managers is recreated below as a pass-through view with every column
alter table public.place_managers rename to place_members;
alter index public.place_managers_pkey rename to place_members_pkey;
alter index public.place_managers_one_per_guest rename to place_members_one_per_guest;
alter index public.place_managers_place_idx rename to place_members_place_idx;
alter index public.place_managers_consumer_idx rename to place_members_consumer_idx;
alter index public.place_managers_one_owner rename to place_members_one_owner;
alter table public.place_members rename constraint place_managers_check to place_members_check;
alter table public.place_members rename constraint place_managers_consumer_id_fkey to place_members_consumer_id_fkey;
alter table public.place_members rename constraint place_managers_method_check to place_members_method_check;
alter table public.place_members rename constraint place_managers_note_check to place_members_note_check;
alter table public.place_members rename constraint place_managers_place_id_fkey to place_members_place_id_fkey;
alter table public.place_members rename constraint place_managers_role_check to place_members_role_check;

create view public.place_managers with (security_invoker = true) as
select * from public.place_members;
revoke all on table public.place_managers from public, anon, authenticated;
grant all on table public.place_managers to service_role;

CREATE OR REPLACE FUNCTION public.place_verification_approve(p_place_id uuid, p_consumer_id uuid, p_method text, p_days integer, p_request_id uuid DEFAULT NULL::uuid, p_reviewer text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_role text;
begin
  if p_days is null or p_days < 1 or p_days > 730 then
    raise exception 'place_verification_approve: days out of range (%)', p_days;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  if p_request_id is not null then
    update public.place_verification_requests
       set status = 'approved', decided_at = now(), reviewer_email = p_reviewer,
           decision_note = p_note
     where id = p_request_id and place_id = p_place_id and consumer_id = p_consumer_id
       and status = 'pending';
    if not found then
      return null;
    end if;
  end if;

  -- An expired owner no longer holds the place: free the owner seat.
  update public.place_members
     set revoked_at = now(), revoked_by = 'expired', updated_at = now()
   where place_id = p_place_id and role = 'owner' and revoked_at is null
     and expires_at <= now() and consumer_id <> p_consumer_id;

  -- The caller's own row keeps its role (an owner re-verifying stays owner);
  -- a new row is the owner only while the seat is free.
  select role into v_role from public.place_members
   where place_id = p_place_id and consumer_id = p_consumer_id and revoked_at is null;
  if v_role is null then
    v_role := case when exists (
      select 1 from public.place_members
       where place_id = p_place_id and role = 'owner' and revoked_at is null
    ) then 'editor' else 'owner' end;
  end if;

  update public.place_members
     set method = p_method, verified_at = now(), expires_at = 'infinity'::timestamptz,
         note = coalesce(p_note, note), updated_at = now()
   where place_id = p_place_id and consumer_id = p_consumer_id and revoked_at is null
  returning id into v_id;

  if v_id is null then
    insert into public.place_members (place_id, consumer_id, method, expires_at, note, role)
    values (p_place_id, p_consumer_id, p_method, 'infinity'::timestamptz, p_note, v_role)
    returning id into v_id;
  end if;

  update public.place_verification_requests
     set status = 'approved', decided_at = now(), reviewer_email = coalesce(p_reviewer, reviewer_email),
         decision_note = coalesce(decision_note, 'Verified by ' || p_method)
   where place_id = p_place_id and consumer_id = p_consumer_id and status = 'pending';

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if not exists (
    select 1 from public.place_members
     where id = p_to_manager_id and place_id = p_place_id and role = 'editor'
       and revoked_at is null and expires_at > now()
  ) then
    return false;
  end if;
  update public.place_members set role = 'editor', updated_at = now()
   where place_id = p_place_id and role = 'owner' and revoked_at is null;
  update public.place_members set role = 'owner', updated_at = now()
   where id = p_to_manager_id;
  return true;
end;
$function$;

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
