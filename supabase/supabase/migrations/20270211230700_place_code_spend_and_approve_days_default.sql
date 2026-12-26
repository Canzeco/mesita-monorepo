-- MESITA-7828, step 1 of 3: p_days gets a default on
-- public.place_code_spend_and_approve, so a call without it resolves.
--
-- p_days is dead: this function only range-checks it (1..730) and the grant
-- (internal.place_verification_grant) takes no days and writes expires_at =
-- 'infinity'. The Edge Functions always send 365. Removing the parameter
-- takes three merges, because a merge applies the migration minutes before
-- the Edge Functions redeploy:
--   1. this migration: the default, nothing else. The body is the live one
--      (production catalog, 2026-12-25), unchanged. A call with four
--      arguments behaves as before; a call with three now resolves to 365.
--   2. the Edge Functions stop sending p_days (place_verification_decide
--      already has DEFAULT 365).
--   3. both functions are re-created without the parameter.
--
-- create or replace keeps the function's oid, owner and ACL
-- ({postgres, service_role}); adding a default to the last parameter is
-- allowed. A function holds no data; the swap takes no table lock.
--
-- Rollback: only before step 3, and only while every caller still sends
-- p_days: a follow-up migration drops
--   public.place_code_spend_and_approve(uuid, uuid, text, integer)
-- and re-creates it with the same body and `p_days integer` (create or
-- replace cannot remove a default), then revokes EXECUTE from public, anon
-- and authenticated and grants it to service_role.

create or replace function public.place_code_spend_and_approve(
  p_place_id uuid, p_consumer_id uuid, p_code_hash text, p_days integer default 365
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v jsonb;
begin
  if p_days is null or p_days < 1 or p_days > 730 then
    raise exception 'place_code_spend_and_approve: days out of range (%)', p_days;
  end if;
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
