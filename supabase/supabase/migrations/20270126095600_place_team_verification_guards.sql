-- MESITA-6168: three places that wrote or read in two steps now do it in one.
--
-- 1. place_code_spend_and_approve: the right claim code is spent and the guest
--    approved in one transaction. Before, the Edge Function deleted the code and
--    then called place_verification_approve; if the approval failed the code
--    was gone and the guest had to call the place again.
-- 2. place_verification_request_create: the "three requests a day" count and the
--    insert run under one advisory lock on the guest, so parallel requests can
--    not all pass the count.
-- 3. place_views_log: returns each event's anonymous_id (no side read matched by
--    millisecond timestamp) and pages by a compound cursor (created_at, kind,
--    id), so events that share a timestamp across a page boundary are not lost.
--
-- Additive for callers: the new arguments have defaults and the new columns are
-- extra, so the functions deployed before this run unchanged against it.
-- Rollback: drop the two new functions; recreate place_views_log from
-- 20261204160000_consumer_instagram.sql.

-- ── 1. spend the code and approve ───────────────────────────────────────────
create or replace function public.place_code_spend_and_approve(
  p_place_id uuid, p_consumer_id uuid, p_code_hash text, p_days integer
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  -- Only one request can delete the row; a later one finds nothing.
  delete from public.place_verification_codes
   where place_id = p_place_id and consumer_id = p_consumer_id and code_hash = p_code_hash;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  -- A failure here rolls the delete back with it: the code is not lost.
  perform public.place_verification_approve(p_place_id, p_consumer_id, 'phone_code', p_days);
  return jsonb_build_object('ok', true);
end;
$function$;

comment on function public.place_code_spend_and_approve(uuid, uuid, text, integer) is
  'MESITA-6168: spends the matching claim code and approves the guest (method phone_code) in one transaction. {ok:true} or {ok:false, code:expired}. service_role only.';

revoke all on function public.place_code_spend_and_approve(uuid, uuid, text, integer) from public;
revoke execute on function public.place_code_spend_and_approve(uuid, uuid, text, integer) from anon, authenticated;
grant execute on function public.place_code_spend_and_approve(uuid, uuid, text, integer) to service_role;

-- ── 2. the request, capped per guest ────────────────────────────────────────
create or replace function public.place_verification_request_create(
  p_place_id uuid, p_consumer_id uuid, p_name text, p_role text, p_contact text, p_note text, p_max integer
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('place_verification_request:' || p_consumer_id::text));

  if exists (
    select 1 from public.place_verification_requests
     where place_id = p_place_id and consumer_id = p_consumer_id and status = 'pending'
  ) then
    return jsonb_build_object('ok', true, 'outcome', 'already_pending');
  end if;

  if (select count(*) from public.place_verification_requests
       where consumer_id = p_consumer_id and created_at >= now() - interval '1 day') >= p_max then
    return jsonb_build_object('ok', false, 'code', 'too_many_requests');
  end if;

  insert into public.place_verification_requests (place_id, consumer_id, name, role, contact, note)
  values (p_place_id, p_consumer_id, p_name, p_role, p_contact, p_note);
  return jsonb_build_object('ok', true, 'outcome', 'pending');
exception when unique_violation then
  return jsonb_build_object('ok', true, 'outcome', 'already_pending');
end;
$function$;

comment on function public.place_verification_request_create(uuid, uuid, text, text, text, text, integer) is
  'MESITA-6168: the pending "this is my place" request, refused past p_max requests in a rolling day; count and insert under one advisory lock on the guest. {ok:true, outcome} or {ok:false, code:too_many_requests}. service_role only.';

revoke all on function public.place_verification_request_create(uuid, uuid, text, text, text, text, integer) from public;
revoke execute on function public.place_verification_request_create(uuid, uuid, text, text, text, text, integer) from anon, authenticated;
grant execute on function public.place_verification_request_create(uuid, uuid, text, text, text, text, integer) to service_role;

-- ── 3. the views log: anonymous_id and a compound cursor ────────────────────
-- contract-drop-ok: unused the name stays: recreated below with two more arguments (defaulted) and two more columns; the caller's named arguments still resolve
drop function public.place_views_log(uuid, timestamptz, integer, text);

create function public.place_views_log(
  p_place_id uuid,
  p_before timestamptz default null,
  p_limit integer default 31,
  p_customer text default null,
  p_before_kind text default null,
  p_before_id bigint default null
)
returns table(consumer_id uuid, kind text, created_at timestamptz, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, customer text, anonymous_id uuid, event_id bigint)
language sql
stable security definer
set search_path to 'public'
as $function$
  select e.consumer_id, e.kind, e.created_at,
         c.first_name,
         c.avatar_url,
         case when c.id is not null then public.place_shown_handle(c) end,
         case when v.named then i.instagram_followers_count end,
         c.plan,
         not v.named,
         c.id is not null
           and i.instagram_handle is not null
           and i.instagram_verified_at is not null,
         public.place_customer_key(p_place_id, e.consumer_id),
         e.anonymous_id,
         e.id
    from public.place_events e
    left join public.consumers c on c.id = e.consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
    cross join lateral (
      select c.id is not null and public.place_activity_visible(c) as named
    ) v
   where e.place_id = p_place_id
     and (e.consumer_id is null or c.deleted_at is null)
     and (e.consumer_id is null or c.id is not null)
     -- order is created_at desc, kind, id: the cursor is the last row of the page
     and (p_before is null
          or e.created_at < p_before
          or (p_before_kind is not null and e.created_at = p_before
              and (e.kind > p_before_kind
                   or (e.kind = p_before_kind and p_before_id is not null and e.id > p_before_id))))
     and (p_customer is null or public.place_customer_key(p_place_id, e.consumer_id) = p_customer)
   order by e.created_at desc, e.kind, e.id
   limit least(greatest(p_limit, 1), 200)
$function$;

comment on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint) is
  'MESITA-3213: Business Views'' log, newest first. Who is named follows place_activity_feed; the handle by place_shown_handle (MESITA-4659: opt-in). MESITA-4538: an optional customer filter. MESITA-4678: a signed-out open is a row with no person and no customer key. MESITA-6168: anonymous_id and event_id per row; the page after is the compound cursor (p_before, p_before_kind, p_before_id) of the last row. Reads place_events as place_views_events does (no closed account). service_role only.';

revoke all on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint) from public;
revoke execute on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint) from anon, authenticated;
grant execute on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint) to service_role;
