-- MESITA-6944 — a place's team gains Viewers, and an invite carries its role.
--
-- Pato, 2026-12-14: "In places there are no owners, editors, viewers … you can
-- decide the roles". One owner per place stays (MESITA-3120).
--
--   place_members.role   owner | editor | viewer. A viewer sees the profile,
--                        Premier, views, visits and the team and changes
--                        nothing (the business-* EFs enforce it).
--   place_invites.role   editor | viewer: the seat an accepted invite becomes.
--   place_invite_accept  seats the invite's role.
--   place_transfer_owner the owner may hand the place to an editor or a viewer;
--                        the old owner stays on as an editor.
--   place_verification_decide  revoking an owner promotes the oldest editor,
--                        else the oldest viewer; a named successor may be either.

alter table public.place_members drop constraint if exists place_members_role_check;
alter table public.place_members
  add constraint place_members_role_check check (role in ('owner', 'editor', 'viewer'));
comment on column public.place_members.role is
  'MESITA-6944 owner (one per place: team, money, transfer), editor (profile, customers, bids) or viewer (sees, changes nothing).';

alter table public.place_invites
  add column role text not null default 'editor' check (role in ('editor', 'viewer'));
comment on column public.place_invites.role is 'MESITA-6944 the seat an accepted invite becomes: editor or viewer.';

create or replace function public.place_invite_accept(p_email text, p_consumer_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_inv record;
  v_count integer := 0;
begin
  for v_inv in
    select i.id, i.place_id, i.role from public.place_invites i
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
      values (v_inv.place_id, p_consumer_id, 'invite', 'infinity'::timestamptz, v_inv.role, 'Invited by the owner');
    end if;
    update public.place_invites set accepted_at = now(), accepted_by = p_consumer_id where id = v_inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

create or replace function public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if not exists (
    select 1 from public.place_members
     where id = p_to_manager_id and place_id = p_place_id and role in ('editor', 'viewer')
       and revoked_at is null and expires_at > now()
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_an_editor');
  end if;
  update public.place_members set role = 'editor', updated_at = now()
   where place_id = p_place_id and role = 'owner' and revoked_at is null;
  update public.place_members set role = 'owner', updated_at = now()
   where id = p_to_manager_id;
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

create or replace function public.place_verification_decide(p_decision text, p_request_id uuid, p_manager_id uuid, p_successor_id uuid, p_reviewer text, p_note text, p_actor uuid, p_days integer default 365)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_req record;
  v_mem record;
  v_member_id uuid;
  v_role text;
  v_successor uuid;
  v_invites integer := 0;
begin
  if p_decision not in ('approve', 'reject', 'revoke') then
    raise exception 'place_verification_decide: unknown decision (%)', p_decision;
  end if;

  if p_decision = 'revoke' then
    select place_id into v_mem from public.place_members
     where id = p_manager_id and revoked_at is null;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    perform pg_advisory_xact_lock(hashtext('place_verification:' || v_mem.place_id::text));
    -- Read again under the lock: another decision may have revoked it.
    select id, place_id, consumer_id, role into v_mem from public.place_members
     where id = p_manager_id and revoked_at is null for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;

    if v_mem.role = 'owner' then
      if p_successor_id is not null then
        select id into v_successor from public.place_members
         where id = p_successor_id and place_id = v_mem.place_id and role in ('editor', 'viewer')
           and revoked_at is null and expires_at > now();
        if v_successor is null then
          return jsonb_build_object('ok', false, 'code', 'bad_successor');
        end if;
      else
        -- The oldest editor, else the oldest viewer (MESITA-6944).
        select id into v_successor from public.place_members
         where place_id = v_mem.place_id and role in ('editor', 'viewer')
           and revoked_at is null and expires_at > now()
         order by (role = 'viewer'), created_at, id limit 1;
      end if;
    end if;

    update public.place_members
       set revoked_at = now(), revoked_by = p_reviewer, note = coalesce(nullif(btrim(p_note), ''), note), updated_at = now()
     where id = v_mem.id;

    if v_mem.role = 'owner' then
      if v_successor is not null then
        update public.place_members set role = 'owner', updated_at = now() where id = v_successor;
      end if;
      update public.place_invites set revoked_at = now()
       where place_id = v_mem.place_id and accepted_at is null and revoked_at is null;
      get diagnostics v_invites = row_count;
    end if;

    insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
    values ('update', 'succeeded', v_mem.place_id, p_actor, 'business-verification-decide',
      jsonb_build_object('decision', 'revoke', 'manager_id', v_mem.id, 'consumer_id', v_mem.consumer_id,
        'role', v_mem.role, 'successor_id', v_successor, 'invites_revoked', v_invites, 'note', p_note));
    return jsonb_build_object('ok', true, 'code', 'ok', 'successor_id', v_successor, 'invites_revoked', v_invites);
  end if;

  select id, place_id, consumer_id into v_req from public.place_verification_requests
   where id = p_request_id and status = 'pending';
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_pending');
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || v_req.place_id::text));

  if p_decision = 'approve' then
    -- Closes the request itself; null when another decision got there first.
    v_member_id := public.place_verification_approve(
      v_req.place_id, v_req.consumer_id, 'review', p_days, v_req.id, p_reviewer, p_note);
    if v_member_id is null then
      return jsonb_build_object('ok', false, 'code', 'not_pending');
    end if;
    select role into v_role from public.place_members where id = v_member_id;
  else
    update public.place_verification_requests
       set status = 'rejected', decided_at = now(), reviewer_email = p_reviewer, decision_note = p_note
     where id = v_req.id and status = 'pending';
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_pending');
    end if;
  end if;

  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('update', 'succeeded', v_req.place_id, p_actor, 'business-verification-decide',
    jsonb_build_object('decision', p_decision, 'request_id', v_req.id, 'consumer_id', v_req.consumer_id,
      'role', v_role, 'note', p_note));
  return jsonb_build_object('ok', true, 'code', 'ok', 'role', v_role);
end;
$function$;
