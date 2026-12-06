-- MESITA-6170: a staff verification decision is one transaction under the
-- place's verification lock, and Business Views counts in SQL.
--
-- 1. place_verification_decide(...) approves, rejects or revokes. It answers
--    jsonb {ok, code, ...} (the convention of MESITA-5519):
--      approve  -> {ok, role}: the role the guest now holds, so the reviewer
--                  sees "editor" when the place already had an owner.
--      reject   -> {ok}
--      revoke   -> {ok, successor_id, invites_revoked}: revoking an owner
--                  promotes the named editor (or the oldest live editor) and
--                  revokes the place's open invites, so a place is never left
--                  with editors and invites but no owner.
--    The admin_operator_events row, with the reviewer's note, is written in
--    the same transaction: a decision without its audit row cannot commit.
--    A revoke keeps the member's approval note unless the reviewer wrote a new one.
--    Refusals: not_pending, not_found, bad_successor.
-- 2. place_views_summary(place) returns the Views numbers in one query
--    instead of every raw view event paged to the Edge Function.
--
-- Additive: two new functions; place_verification_approve is untouched (the
-- phone-code door still calls it).

create or replace function public.place_verification_decide(
  p_decision text,
  p_request_id uuid,
  p_manager_id uuid,
  p_successor_id uuid,
  p_reviewer text,
  p_note text,
  p_actor uuid,
  p_days integer default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public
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
         where id = p_successor_id and place_id = v_mem.place_id and role = 'editor'
           and revoked_at is null and expires_at > now();
        if v_successor is null then
          return jsonb_build_object('ok', false, 'code', 'bad_successor');
        end if;
      else
        select id into v_successor from public.place_members
         where place_id = v_mem.place_id and role = 'editor'
           and revoked_at is null and expires_at > now()
         order by created_at, id limit 1;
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

comment on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid, integer) is
  'MESITA-6170: a super-admin approves, rejects or revokes in one transaction under the place verification lock, with the admin_operator_events row. Revoking an owner promotes the named (or oldest) editor and revokes open invites. service_role only.';

revoke all on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid, integer) from public;
revoke execute on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid, integer) from anon, authenticated;
grant execute on function public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid, integer) to service_role;

-- Business › Views numbers in one query (what synthesizeViews counted in the
-- Edge Function): every open, signed-out opens, distinct guests, guests who
-- came on two or more UTC days, and the 7 and 30 day windows. Closed accounts
-- drop out through place_views_events, as the chart does.
create or replace function public.place_views_summary(p_place_id uuid)
returns table (
  views bigint,
  anonymous bigint,
  viewers bigint,
  returning_viewers bigint,
  views_7d bigint,
  views_30d bigint,
  viewers_30d bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with v as (
    select consumer_id, created_at
      from public.place_views_events(p_place_id)
     where kind = 'viewed'
  ),
  per_guest as (
    select consumer_id, count(distinct (created_at at time zone 'UTC')::date) as days
      from v where consumer_id is not null group by consumer_id
  )
  select
    (select count(*) from v),
    (select count(*) from v where consumer_id is null),
    (select count(*) from per_guest),
    (select count(*) from per_guest where days > 1),
    (select count(*) from v where created_at >= now() - interval '7 days'),
    (select count(*) from v where created_at >= now() - interval '30 days'),
    (select count(distinct consumer_id) from v
      where consumer_id is not null and created_at >= now() - interval '30 days')
$$;

comment on function public.place_views_summary(uuid) is
  'MESITA-6170: Business Views numbers for one place in one query (views, signed-out, guests, returning guests, 7 and 30 days). service_role only.';

revoke all on function public.place_views_summary(uuid) from public;
revoke execute on function public.place_views_summary(uuid) from anon, authenticated;
grant execute on function public.place_views_summary(uuid) to service_role;
