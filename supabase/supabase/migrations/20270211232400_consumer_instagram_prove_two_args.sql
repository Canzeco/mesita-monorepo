-- MESITA-8013, step 3 of MESITA-7921: public.consumer_instagram_prove loses
-- its two unread parameters, p_followers and p_private, and keeps
-- (p_code text, p_handle text).
--
-- Proved before this file was written (read-only, 2026-12-26 04:00Z):
--   * main: the one caller is _shared/social/instagram-dm-proof.ts, and it
--     sends p_code and p_handle only (#7649, merged 03:38:52Z).
--   * production: webhook-instagram-message was redeployed after that
--     (v206, 03:57:56Z) and its downloaded bundle sends the same two.
--   * production catalog: no other function body, view, policy, trigger,
--     column default, cron job or pg_depend row names the function. It has
--     one signature, owner postgres, no comment, and the ACL below.
--
-- create or replace cannot remove a parameter, so the function is dropped and
-- created, in ONE transaction: no call lands in between, and two overloads
-- never coexist. No table is locked and no data is touched.
--
-- The body is production's (pg_get_functiondef, 2026-12-26) minus the
-- MESITA-5455 comment about the two parameters. A new function gets EXECUTE
-- for public by default, so the revoke is in the same transaction: this
-- function proves a guest's Instagram, and only service_role may run it.
--
-- Idempotent: a second run drops nothing and replaces the function with itself.
--
-- Rollback: a follow-up migration, in one transaction, drops
-- public.consumer_instagram_prove(text, text), creates the definition below,
-- revokes all on it from public, anon and authenticated, and grants execute
-- to service_role. Calls with two arguments work against both shapes, so no
-- Edge Function needs a revert.
--
--   owner: postgres
--   acl:   {postgres=X/postgres,service_role=X/postgres}
--
--   CREATE OR REPLACE FUNCTION public.consumer_instagram_prove(p_code text, p_handle text, p_followers integer DEFAULT NULL::integer, p_private boolean DEFAULT NULL::boolean)
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
--   AS $function$
--   declare
--     v_consumer uuid;
--     v_claim public.consumer_instagram_claims;
--   begin
--     -- MESITA-5455: p_followers and p_private stay in the signature and are
--     -- not read.
--     perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
--     select consumer_id into v_consumer from public.consumer_instagram_claims where code = p_code;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'unknown');
--     end if;
--     -- The guest row first, as a handle change takes them.
--     perform 1 from public.consumers where id = v_consumer for update;
--     select * into v_claim from public.consumer_instagram_claims where code = p_code for update;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'unknown');
--     end if;
--     if v_claim.created_at < now() - interval '15 minutes' then
--       return jsonb_build_object('ok', false, 'code', 'expired');
--     end if;
--     if v_claim.handle <> p_handle then
--       update public.consumer_instagram_claims set failed_reason = 'wrong_account' where code = p_code;
--       return jsonb_build_object('ok', false, 'code', 'wrong_account');
--     end if;
--
--     -- Whoever else saved this handle loses it, and with it the yes to copy
--     -- its photo and any copy already made (MESITA-5233).
--     update public.consumers c
--        set avatar_url = null
--       from public.consumer_instagram o
--      where o.consumer_id = c.id
--        and o.instagram_handle = p_handle
--        and o.consumer_id <> v_consumer
--        and c.avatar_url ilike any (array['%/consumer-avatars/' || c.id::text || '/instagram-%', '%/consumer-avatars/' || c.avatar_key::text || '/instagram-%']);
--     update public.consumer_instagram
--        set instagram_handle = null,
--            instagram_verified_at = null,
--            instagram_handle_shown = null,
--            instagram_followers_count = null,
--            instagram_synced_at = null,
--            use_instagram_photo = false
--      where instagram_handle = p_handle
--        and consumer_id <> v_consumer;
--
--     update public.consumer_instagram i
--        set instagram_proved_at = now()
--       from public.consumers c
--      where i.consumer_id = v_consumer
--        and c.id = i.consumer_id
--        and i.instagram_handle = p_handle
--        and c.deleted_at is null;
--     if not found then
--       return jsonb_build_object('ok', false, 'code', 'unknown');
--     end if;
--     delete from public.consumer_instagram_claims where code = p_code;
--     return jsonb_build_object('ok', true, 'code', 'verified');
--   end;
--   $function$

begin;

-- The four-argument signature only; the name lives on in the create below.
-- contract-drop-ok: #7649
drop function if exists public.consumer_instagram_prove(text, text, integer, boolean);

CREATE OR REPLACE FUNCTION public.consumer_instagram_prove(p_code text, p_handle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_consumer uuid;
  v_claim public.consumer_instagram_claims;
begin
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  select consumer_id into v_consumer from public.consumer_instagram_claims where code = p_code;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown');
  end if;
  -- The guest row first, as a handle change takes them.
  perform 1 from public.consumers where id = v_consumer for update;
  select * into v_claim from public.consumer_instagram_claims where code = p_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown');
  end if;
  if v_claim.created_at < now() - interval '15 minutes' then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v_claim.handle <> p_handle then
    update public.consumer_instagram_claims set failed_reason = 'wrong_account' where code = p_code;
    return jsonb_build_object('ok', false, 'code', 'wrong_account');
  end if;

  -- Whoever else saved this handle loses it, and with it the yes to copy
  -- its photo and any copy already made (MESITA-5233).
  update public.consumers c
     set avatar_url = null
    from public.consumer_instagram o
   where o.consumer_id = c.id
     and o.instagram_handle = p_handle
     and o.consumer_id <> v_consumer
     and c.avatar_url ilike any (array['%/consumer-avatars/' || c.id::text || '/instagram-%', '%/consumer-avatars/' || c.avatar_key::text || '/instagram-%']);
  update public.consumer_instagram
     set instagram_handle = null,
         instagram_verified_at = null,
         instagram_handle_shown = null,
         instagram_followers_count = null,
         instagram_synced_at = null,
         use_instagram_photo = false
   where instagram_handle = p_handle
     and consumer_id <> v_consumer;

  update public.consumer_instagram i
     set instagram_proved_at = now()
    from public.consumers c
   where i.consumer_id = v_consumer
     and c.id = i.consumer_id
     and i.instagram_handle = p_handle
     and c.deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown');
  end if;
  delete from public.consumer_instagram_claims where code = p_code;
  return jsonb_build_object('ok', true, 'code', 'verified');
end;
$function$;

alter function public.consumer_instagram_prove(text, text) owner to postgres;
revoke all on function public.consumer_instagram_prove(text, text) from public, anon, authenticated;
grant execute on function public.consumer_instagram_prove(text, text) to service_role;

notify pgrst, 'reload schema';

commit;
