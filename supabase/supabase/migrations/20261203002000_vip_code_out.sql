-- MESITA-5455: VIP is deleted (Pato, 2026-12-02). This is the "stop using
-- it" half of expand/contract: after it, no SQL function body reads or
-- writes a VIP table, column or function, except the three the drop PR
-- removes (admin_remove_vip, consumer_redeem_vip_invitation,
-- consumer_is_vip_for_money). Nothing is dropped here: the tables, the
-- columns (consumers.guest_class & co., instagram_vip_status,
-- instagram_vip_checked_at, consumer_instagram_claims.vip_check,
-- place_payment_settings.voucher_vip, the *_vip_bps rates) and their
-- constraints stay until a later PR (contract-drops).
--
-- Live data when written: 0 VIP guests, 0 partners, 0 codes, 0 voucher_vip
-- purchases, 0 VIP cashback entries, voucher_vip off everywhere.
--
-- What changes:
--   a. consumer_instagram_prove keeps its signature; it no longer writes
--      instagram_vip_status / instagram_vip_checked_at, reads no vip_check,
--      and no longer sets instagram_followers_count from p_followers (the
--      DM proof stopped asking Meta for the count; only VIP needed it).
--   b. consumers_instagram_reset (trigger) no longer clears the VIP check.
--   c. loyalty_cards_contracts_end (trigger) no longer writes voucher_vip.
--   d. place_payment_settings_stripe_guard (trigger) drops voucher_vip.
--   e. place_guest_face drops its 'vip' key (readers: place_customers,
--      place_monitor_list, passed through to Business Monitor/Customers).
--   f. place_recent_likers, place_activity_feed, place_activity_history_by,
--      place_activity_people, place_views_log stop reading consumers.guest_class:
--      their guest_class output column is null from here on (no Edge Function
--      reads it any more). The column itself leaves their RETURNS TABLE in the
--      drop PR: changing a return type needs drop + create, which
--      contract-drops refuses while the deployed functions still call these
--      (MESITA-5427), so this PR keeps each shape and its grants as they are.
--   g. place_cashback_rates returns (welcome_bps, returning_bps) only; its
--      callers pay_bill_quote and pay_tab_grant_cashback read r.returning_bps
--      from a `record` and need no change.
--
-- Rollback: re-run the previous definitions (20261201040000_likers_photo_first,
-- 20261124123000_sex_other, 20261124113000_social_levels,
-- 20261129210000_instagram_for_social, 20261125060000_drop_dead_schema,
-- 20261128230000_offers_one_package and the latest create of each trigger
-- function); every VIP column still exists, so the old bodies apply as is.

-- ── a. The DM proof ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.consumer_instagram_prove(p_code text, p_handle text, p_followers integer DEFAULT NULL::integer, p_private boolean DEFAULT NULL::boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_consumer uuid;
  v_claim public.consumer_instagram_claims;
begin
  -- MESITA-5455: p_followers and p_private stay in the signature and are
  -- not read.
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  select consumer_id into v_consumer from public.consumer_instagram_claims where code = p_code;
  if not found then
    return 'unknown';
  end if;
  -- The guest row first, as a handle change takes them.
  perform 1 from public.consumers where id = v_consumer for update;
  select * into v_claim from public.consumer_instagram_claims where code = p_code for update;
  if not found then
    return 'unknown';
  end if;
  if v_claim.created_at < now() - interval '15 minutes' then
    return 'expired';
  end if;
  if v_claim.handle <> p_handle then
    update public.consumer_instagram_claims set failed_reason = 'wrong_account' where code = p_code;
    return 'wrong_account';
  end if;

  update public.consumers
     set instagram_handle = null,
         instagram_verified_at = null,
         instagram_handle_shown = null,
         instagram_followers_count = null,
         instagram_synced_at = null,
         -- MESITA-5233: the yes and an Instagram copy belonged to that account.
         use_instagram_photo = false,
         avatar_url = case
           when avatar_url ilike '%/consumer-avatars/' || id::text || '/instagram-%' then null
           else avatar_url
         end
   where instagram_handle = p_handle
     and id <> v_consumer;

  update public.consumers
     set instagram_proved_at = now()
   where id = v_consumer
     and instagram_handle = p_handle
     and deleted_at is null;
  if not found then
    return 'unknown';
  end if;
  delete from public.consumer_instagram_claims where code = p_code;
  return 'verified';
end;
$function$;

-- ── b. A new handle resets the proof ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.consumers_instagram_reset()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.instagram_handle is distinct from old.instagram_handle then
    new.instagram_proved_at := null;
    -- MESITA-5233: a yes to copy the photo belongs to one account.
    new.use_instagram_photo := false;
    delete from public.consumer_instagram_claims where consumer_id = new.id;
  end if;
  if new.instagram_handle is not null
     and new.instagram_handle_shown is true
     and new.instagram_proved_at is null
     and (new.instagram_handle is distinct from old.instagram_handle
          or old.instagram_handle_shown is distinct from true)
     and exists (
       select 1 from public.consumers o
        where o.instagram_handle = new.instagram_handle
          and o.instagram_proved_at is not null
          and o.deleted_at is null
          and o.id <> new.id
     ) then
    raise exception 'handle_proved_elsewhere';
  end if;
  return new;
end;
$function$;

-- ── c. A credits agreement that ends turns every offer off ──────────────────
CREATE OR REPLACE FUNCTION public.loyalty_cards_contracts_end()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.ended_at is not null and old.ended_at is null
     and coalesce(current_setting('mesita.contract_resign', true), '') <> 'on' then
    update public.place_payment_settings
       set loyalty_cards = false,
           prepayments = false,
           voucher_200 = false, voucher_1000 = false, voucher_5000 = false,
           voucher_welcome = false,
           updated_at = now()
     where place_id = new.place_id;
  end if;
  return new;
end;
$function$;

-- ── d. The Stripe guard ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.place_payment_settings_stripe_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  turning_on boolean;
begin
  if tg_op = 'INSERT' then
    turning_on := new.pay_cards or new.prepayments or new.loyalty_cards
               or new.voucher_200 or new.voucher_1000 or new.voucher_5000
               or new.voucher_welcome;
  else
    turning_on := (new.pay_cards and not old.pay_cards)
               or (new.prepayments and not old.prepayments)
               or (new.loyalty_cards and not old.loyalty_cards)
               or (new.voucher_200 and not old.voucher_200)
               or (new.voucher_1000 and not old.voucher_1000)
               or (new.voucher_5000 and not old.voucher_5000)
               or (new.voucher_welcome and not old.voucher_welcome);
  end if;
  if turning_on and not exists (
    select 1 from public.place_payment_accounts a
     where a.place_id = new.place_id and a.charges_enabled
  ) then
    raise exception 'needs_stripe: Offers, Mesita Payments and Mesita Prepayments need a Stripe account that takes cards'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

-- ── e. A guest's face on a Business row ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.place_guest_face(p_consumer_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when c.id is null then null else jsonb_build_object(
           'avatar_url', c.avatar_url,
           'instagram', c.instagram_handle is not null
                        and c.instagram_verified_at is not null) end
    from (select 1) one
    left join public.consumers c on c.id = p_consumer_id
$function$;
comment on function public.place_guest_face(uuid) is
  'MESITA-4554: a guest''s face on a Business Monitor row: photo (hidden when they appear anonymous), verified Instagram (VIP left, MESITA-5455). service_role only.';

-- ── f. The people readers stop reading guest_class ──────────────────────────
CREATE OR REPLACE FUNCTION public.place_recent_likers(p_place_ids uuid[], p_limit integer DEFAULT 3)
 RETURNS TABLE(place_id uuid, created_at timestamp with time zone, avatar_url text, sex text, birth_year integer, guest_class text, total bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.place_id, t.created_at, t.avatar_url, t.sex, t.birth_year, null::text, t.total
    from (
      select a.place_id, a.created_at, c.avatar_url, c.sex, c.birth_year,
             row_number() over (
               partition by a.place_id
               order by (c.avatar_url is null or btrim(c.avatar_url) = ''), a.created_at desc, a.consumer_id
             ) as rn,
             count(*) over (partition by a.place_id) as total
        from public.place_activity a
        join public.consumers c on c.id = a.consumer_id
       where a.place_id = any (p_place_ids[1:100])
         and a.kind = 'saved'
         and not a.quiet
         and c.deleted_at is null
         and public.consumer_social_level(c) <> 'private'
    ) t
   where t.rn <= least(greatest(coalesce(p_limit, 3), 1), 5)
   order by t.place_id, t.rn
$function$;
comment on function public.place_recent_likers(uuid[], integer) is
  'MESITA-5226, MESITA-5344: Home''s like bar. Per place (up to 100), the non-private likers (at most 5), the newest with a photo first, then the newest without one: photo, sex, birth year, and the place''s total (the Class column is null since VIP left, MESITA-5455). No id, no name. service_role only.';

CREATE OR REPLACE FUNCTION public.place_activity_feed(p_limit integer DEFAULT 200, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_place_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(consumer_id uuid, place_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, guest_class text, plan text, anonymous boolean, instagram boolean, lat double precision, lng double precision, birth_year integer, sex text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lim as (select least(greatest(p_limit, 1), 500) as n),
  ev as (
    (select e.consumer_id, e.place_id, 'viewed'::text as kind, e.created_at,
            null::double precision as lat, null::double precision as lng
       from public.place_events e
       join public.consumers c on c.id = e.consumer_id
      where e.kind = 'viewed'
        and c.deleted_at is null
        and public.consumer_social_level(c) <> 'private'
        and (p_before is null or e.created_at < p_before)
        and (p_place_id is null or e.place_id = p_place_id)
      order by e.created_at desc
      limit (select n from lim))
    union all
    (select a.consumer_id, a.place_id, a.kind, a.created_at, a.lat, a.lng
       from public.place_activity a
       join public.consumers c on c.id = a.consumer_id
      where a.kind <> 'viewed'
        and not a.quiet
        and c.deleted_at is null
        and public.consumer_social_level(c) <> 'private'
        and (p_before is null or a.created_at < p_before)
        and (p_place_id is null or a.place_id = p_place_id)
      order by a.created_at desc
      limit (select n from lim))
  )
  select ev.consumer_id, ev.place_id, ev.kind, ev.created_at,
         c.first_name,
         case when v.named then c.avatar_url end,
         public.place_shown_handle(c),
         case when v.named then c.instagram_followers_count end,
         null::text,
         c.plan,
         not v.named,
         v.named,
         ev.lat,
         ev.lng,
         c.birth_year::integer,
         c.sex::text
    from ev
    join public.consumers c on c.id = ev.consumer_id
    cross join lateral (
      select public.consumer_social_level(c) = 'instagram' as named
    ) v
   order by ev.created_at desc
   limit (select n from lim)
$function$;
comment on function public.place_activity_feed(integer, timestamptz, uuid) is
  'Social''s feed, newest first (MESITA-2442; pages MESITA-3220; one place MESITA-3417). Private members never appear; the first name shows at the public level (MESITA-4854), photo, handle and mark only at the instagram level (MESITA-4850); birth_year and sex are for the server to shape. service_role only.';

CREATE OR REPLACE FUNCTION public.place_activity_history_by(p_place_id uuid, p_kind text, p_at timestamp with time zone, p_limit integer DEFAULT 200)
 RETURNS TABLE(consumer_id uuid, place_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, guest_class text, plan text, anonymous boolean, instagram boolean, birth_year integer, sex text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with hit as (
    -- The member behind one feed row: any of their views (place_events) or a
    -- like (place_activity) at that place and time.
    select e.consumer_id
      from public.place_events e
     where p_kind = 'viewed'
       and e.kind = 'viewed'
       and e.place_id = p_place_id
       and e.created_at = p_at
    union all
    select a.consumer_id
      from public.place_activity a
     where p_kind <> 'viewed'
       and a.kind = p_kind
       and a.place_id = p_place_id
       and a.created_at = p_at
       and not a.quiet
  ),
  who as (
    select c.*, public.consumer_social_level(c) as social_level
      from hit
      join public.consumers c on c.id = hit.consumer_id
     where c.deleted_at is null
       and public.consumer_social_level(c) <> 'private'
     limit 1
  ),
  hist as (
    select e.consumer_id, e.place_id, 'viewed'::text as kind, e.created_at
      from public.place_events e
      join who on who.id = e.consumer_id
     where e.kind = 'viewed'
    union all
    select a.consumer_id, a.place_id, a.kind, a.created_at
      from public.place_activity a
      join who on who.id = a.consumer_id
     where a.kind = 'saved'
       and not a.quiet
  )
  select r.consumer_id, r.place_id, r.kind, r.created_at,
         who.first_name,
         case when v.named then who.avatar_url end,
         case when v.named then who.instagram_handle end,
         case when v.named then who.instagram_followers_count end,
         null::text,
         who.plan,
         not v.named,
         v.named,
         who.birth_year::integer,
         who.sex::text
    from hist r
    join who on who.id = r.consumer_id
    cross join lateral (select who.social_level = 'instagram' as named) v
   order by r.created_at desc
   limit least(greatest(p_limit, 1), 500)
$function$;
comment on function public.place_activity_history_by(uuid, text, timestamptz, integer) is
  'Social''s person card (MESITA-2609). None for a private member; the first name shows at the public level (MESITA-4854), photo, handle and mark only at the instagram level (MESITA-4850). service_role only.';

CREATE OR REPLACE FUNCTION public.place_activity_people(p_place_id uuid, p_limit integer DEFAULT 5)
 RETURNS TABLE(consumer_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, guest_class text, plan text, total bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with latest as (
    select distinct on (a.consumer_id)
           a.consumer_id, a.kind, a.created_at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.place_id = p_place_id
       and a.kind = 'saved'
       and not a.quiet
       and c.deleted_at is null
       and public.consumer_social_level(c) <> 'private'
     order by a.consumer_id, a.created_at desc
  )
  select l.consumer_id, l.kind, l.created_at,
         c.first_name,
         case when public.consumer_social_level(c) = 'instagram' then c.avatar_url end,
         public.place_shown_handle(c),
         null::integer, null::text, c.plan,
         count(*) over () as total
    from latest l
    join public.consumers c on c.id = l.consumer_id
   order by l.created_at desc
   limit greatest(p_limit, 1)
$function$;
comment on function public.place_activity_people(uuid, integer) is
  'The place profile''s people line: the latest like of each Public member, first name, with photo and handle at the instagram level (MESITA-5222), newest first, with the total. service_role only.';

CREATE OR REPLACE FUNCTION public.place_views_log(p_place_id uuid, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 31, p_customer text DEFAULT NULL::text)
 RETURNS TABLE(consumer_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, guest_class text, plan text, anonymous boolean, instagram boolean, customer text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.consumer_id, e.kind, e.created_at,
         c.first_name,
         c.avatar_url,
         case when c.id is not null then public.place_shown_handle(c) end,
         case when v.named then c.instagram_followers_count end,
         null::text,
         c.plan,
         not v.named,
         c.id is not null
           and c.instagram_handle is not null
           and c.instagram_verified_at is not null,
         public.place_customer_key(p_place_id, e.consumer_id)
    from public.place_views_events(p_place_id) e
    left join public.consumers c on c.id = e.consumer_id
    cross join lateral (
      select c.id is not null and public.place_activity_visible(c) as named
    ) v
   where (e.consumer_id is null or c.id is not null)
     and (p_before is null or e.created_at < p_before)
     and (p_customer is null or public.place_customer_key(p_place_id, e.consumer_id) = p_customer)
   order by e.created_at desc, e.kind
   limit least(greatest(p_limit, 1), 200)
$function$;
comment on function public.place_views_log(uuid, timestamptz, integer, text) is
  'MESITA-3213: Business Views'' log, newest first. Who is named follows place_activity_feed; the handle by place_shown_handle (MESITA-4659: opt-in). MESITA-4538: the per-place customer key out, an optional customer filter in. MESITA-4678: a signed-out open is a row with no person and no customer key. service_role only.';

-- ── g. The rate reader: the one Cashback rate ───────────────────────────────
drop function public.place_cashback_rates(uuid);
CREATE FUNCTION public.place_cashback_rates(p_place_id uuid)
 RETURNS TABLE(welcome_bps integer, returning_bps integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 0, coalesce(d.returning_bps, 500)
    from (select 1) one
    left join public.cashback_defaults d on d.id;
$function$;
comment on function public.place_cashback_rates(uuid) is
  'MESITA-5134: the cashback rate that binds a place now: the package (cashback_defaults), else 5 %. p_place_id is kept so per-place numbers can come back. Welcome reads 0; the VIP lines left (MESITA-5455). Internal.';
revoke all on function public.place_cashback_rates(uuid) from public, anon, authenticated;
grant execute on function public.place_cashback_rates(uuid) to service_role;
