-- MESITA-7846, step 1 of 3 (expand): the two jobs of
-- public.place_verification_decide each get a function of their own, beside
-- it. Nothing calls them yet and place_verification_decide is NOT touched:
-- it keeps its signature, body, grants and comment, and every Edge Function
-- keeps calling it.
--
--   public.place_member_revoke(p_manager_id, p_successor_id, p_reviewer,
--     p_note, p_actor)            the `revoke` branch: staff end a seat.
--   public.place_verification_request_decide(p_decision, p_request_id,
--     p_reviewer, p_note, p_actor) the approve / reject half: staff decide
--                                  a pending request.
--
-- Why two functions: the halves share no variable, statement or return
-- shape (production body, pg_get_functiondef, read 2026-12-25). The revoke
-- branch reads place_members by p_manager_id and returns before the request
-- half starts; the request half reads place_verification_requests by
-- p_request_id and never reads p_manager_id or p_successor_id. Each takes
-- the place lock by itself, with the same key, so they still run one after
-- the other on the same place.
--
-- Why new names and no change to the old function: a merge applies this
-- file within a minute, the Edge Functions redeploy minutes later, so the
-- OLD Edge Function code runs against the NEW schema for a while. It must
-- find place_verification_decide exactly as it was. Two overloads of one
-- name are not an option either (PostgREST could not choose between them
-- for a call with named arguments). So: expand here, switch the callers
-- (step 2, no migration), drop place_verification_decide (step 3).
--
-- The bodies are production's, moved verbatim:
--   * place_member_revoke is the inside of `if p_decision = 'revoke'`:
--     the same two reads (the second under the lock, for update), the same
--     lock key hashtext('place_verification:' || place_id), the same
--     successor pick, updates, invite revoke, admin_operator_events row
--     (source 'business-verification-decide', detail.decision 'revoke') and
--     the same answers: not_found, bad_successor, ok with successor_id and
--     invites_revoked.
--   * place_verification_request_decide is the rest: the same pending read,
--     lock, internal.place_verification_grant call, reject update, audit
--     row and answers: not_pending, ok with role and ask.
--   decision: its guard is `p_decision not in ('approve', 'reject')`. The
--   old guard also let 'revoke' through, to the branch that now lives in
--   place_member_revoke; here 'revoke' has nothing to run, so it raises
--   like any other unknown decision. The raise names the new function.
--
-- A new function gets the default privileges (EXECUTE for public, anon,
-- authenticated and service_role), so each is revoked and granted to the
-- ACL place_verification_decide has: {postgres, service_role}. Owner
-- postgres, security definer and the search_path are the same too.
--
-- Idempotent: create or replace; a second run replaces the two functions
-- with themselves. A function holds no data and the create takes no table
-- lock.
--
-- Rollback: a follow-up migration runs
--   drop function if exists public.place_member_revoke(uuid, uuid, text, text, uuid);
--   drop function if exists public.place_verification_request_decide(text, uuid, text, text, uuid);
-- once no Edge Function on main calls them (before step 2 none does).
-- place_verification_decide needs no restore: this file does not change it.

-- ── place_member_revoke ─────────────────────────────────────────────────────

create or replace function public.place_member_revoke(
  p_manager_id uuid, p_successor_id uuid, p_reviewer text, p_note text, p_actor uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_mem record;
  v_successor uuid;
  v_invites integer := 0;
begin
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
end;
$function$;

revoke all on function public.place_member_revoke(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.place_member_revoke(uuid, uuid, text, text, uuid) to service_role;

comment on function public.place_member_revoke(uuid, uuid, text, text, uuid) is
  'MESITA-7846: a super-admin revokes a seat in one transaction under the place verification lock, with the admin_operator_events row. Revoking an owner promotes the named (or oldest) editor, else viewer, and revokes open invites. The revoke branch of place_verification_decide (MESITA-6170), moved verbatim. service_role only.';

-- ── place_verification_request_decide ───────────────────────────────────────

create or replace function public.place_verification_request_decide(
  p_decision text, p_request_id uuid, p_reviewer text, p_note text, p_actor uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_req record;
  v_role text;
  v_grant jsonb;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'place_verification_request_decide: unknown decision (%)', p_decision;
  end if;

  select id, place_id, consumer_id into v_req from public.place_verification_requests
   where id = p_request_id and status = 'pending';
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_pending');
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || v_req.place_id::text));

  if p_decision = 'approve' then
    -- Closes the request itself; null when another decision got there first.
    v_grant := internal.place_verification_grant(
      v_req.place_id, v_req.consumer_id, 'review', v_req.id, p_reviewer, p_note);
    if not (v_grant ->> 'ok')::boolean then
      return jsonb_build_object('ok', false, 'code', 'not_pending');
    end if;
    v_role := v_grant ->> 'role';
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
      'role', v_role, 'ask', v_grant ->> 'ask', 'note', p_note));
  return jsonb_build_object('ok', true, 'code', 'ok', 'role', v_role, 'ask', v_grant ->> 'ask');
end;
$function$;

revoke all on function public.place_verification_request_decide(text, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.place_verification_request_decide(text, uuid, text, text, uuid) to service_role;

comment on function public.place_verification_request_decide(text, uuid, text, text, uuid) is
  'MESITA-7846: a super-admin approves or rejects a pending verification request in one transaction under the place verification lock, with the admin_operator_events row. The approve / reject half of place_verification_decide (MESITA-6170), moved verbatim. service_role only.';
