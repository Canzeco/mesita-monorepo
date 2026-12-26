-- MESITA-7990, step 3 of 3: public.place_code_spend_and_approve and
-- public.place_verification_decide lose their dead p_days parameter.
--
-- p_days did nothing. internal.place_verification_grant takes no days and
-- writes expires_at = 'infinity'. place_verification_decide never read the
-- parameter; place_code_spend_and_approve only range-checked it (1..730).
-- Step 1 (20270211230700) gave it a default of 365, step 2 (MESITA-7989)
-- made every Edge Function stop sending it.
--
-- Proved before this file was written (read-only, 2026-12-26 01:30Z):
--   * main: no Edge Function, script, pgTAP file or app sends p_days to
--     either function (the other p_days hits are premier_add_days,
--     place_views_days and place_impressions_days: other functions).
--   * production: business-place-code-check and business-verification-decide
--     were redeployed after step 2 merged (01:23Z and 01:29Z).
--   * production catalog: no view, policy, cron job, trigger, column default
--     or pg_depend row names either function, and no other function body
--     does. Each has one signature, owner postgres, ACL
--     {postgres, service_role}.
--
-- create or replace cannot remove a parameter, so each function is dropped
-- and created. Both happen in ONE transaction (the explicit begin/commit
-- below): no call can land between the drop and the create, and two
-- overloads never coexist (PostgREST could not choose between them for a
-- call with named arguments). A function holds no data; the swap takes no
-- table lock.
--
-- The bodies are production's (pg_get_functiondef, 2026-12-26), unchanged,
-- but for one removal:
--   decision: the range check on p_days in place_code_spend_and_approve
--   goes with the parameter. Every caller sent 365, and since step 2 none
--   sends anything, so the raise was unreachable.
--
-- A re-created function gets the default privileges (EXECUTE for public,
-- anon, authenticated and service_role), so each is revoked and granted
-- again to the ACL it had: {postgres, service_role}. Owner postgres,
-- security definer, the search_path and the comments are the same.
--
-- Idempotent: a second run drops nothing and replaces the two functions
-- with themselves.
--
-- Rollback: a follow-up migration, in one transaction, drops
--   public.place_code_spend_and_approve(uuid, uuid, text)
--   public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid)
-- and re-creates both with a last parameter `p_days integer default 365`:
-- place_code_spend_and_approve with the body of
-- 20270211230700_place_code_spend_and_approve_days_default.sql,
-- place_verification_decide with the body below. Then, for both, revoke
-- EXECUTE from public, anon and authenticated and grant it to service_role.
-- Callers that omit p_days keep working against that shape, so no Edge
-- Function needs a revert.

begin;

-- ── place_code_spend_and_approve ────────────────────────────────────────────
-- The drop is of the four-argument signature only; the name lives on in the
-- create below. #7564 (step 2) removed the last call that sent p_days.
-- contract-drop-ok: #7564
drop function if exists public.place_code_spend_and_approve(uuid, uuid, text, integer);

create or replace function public.place_code_spend_and_approve(
  p_place_id uuid, p_consumer_id uuid, p_code_hash text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v jsonb;
begin
  -- Only one request can delete the row; a later one finds nothing.
  delete from public.place_verification_codes
   where place_id = p_place_id and consumer_id = p_consumer_id and code_hash = p_code_hash;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  -- A failure here rolls the delete back with it: the code is not lost.
  v := internal.place_verification_grant(p_place_id, p_consumer_id, 'phone_code', null, null, null);
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'ask', v ->> 'ask'));
end;
$function$;

revoke all on function public.place_code_spend_and_approve(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.place_code_spend_and_approve(uuid, uuid, text) to service_role;

comment on function public.place_code_spend_and_approve(uuid, uuid, text) is
  'MESITA-6168: spends the matching claim code and approves the guest (method phone_code) in one transaction. {ok:true} or {ok:false, code:expired}. service_role only.';

-- ── place_verification_decide ───────────────────────────────────────────────
-- As above: the eight-argument signature only; #7564 removed its last use.
-- contract-drop-ok: #7564
drop function if exists public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid, integer);

create or replace function public.place_verification_decide(
  p_decision text, p_request_id uuid, p_manager_id uuid, p_successor_id uuid,
  p_reviewer text, p_note text, p_actor uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_req record;
  v_mem record;
  v_role text;
  v_successor uuid;
  v_invites integer := 0;
  v_grant jsonb;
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

revoke all on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid) to service_role;

comment on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid) is
  'MESITA-6170: a super-admin approves, rejects or revokes in one transaction under the place verification lock, with the admin_operator_events row. Revoking an owner promotes the named (or oldest) editor and revokes open invites. service_role only.';

commit;
