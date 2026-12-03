-- MESITA-5458 (backend refactor P-MESITA-32, phase 1): the "contract" half of
-- two expand/contract changes. MESITA-5456 (#5368) stopped every SQL body and
-- Edge Function from using split bills and waiter-origin tabs; MESITA-5455
-- (#5370) did the same for VIP. Both are live, so this drops what they left.
--
-- Live data on 2026-12-02 (project yjalywfzdelacdzccpgb):
--   VIP: 0 vip_partners, 0 vip_invitation_codes, 0 vip_invitation_attempts;
--     0 consumers with a VIP partner, code, invite or Instagram VIP status
--     (guest_class is 'regular' on all 18 rows: the generated default);
--     0 claims with vip_check, 0 places with voucher_vip on, 0 voucher_vip
--     purchases, 0 welcome_vip / returning_vip cashback entries.
--   Split bills: 22 pay_tabs, every one origin 'guest', none with
--     parent_tab_id, split_at or split_ways; no duplicate
--     (consumer_id, place_id, pay_request_id).
--
-- What goes:
--   1. VIP functions admin_remove_vip, consumer_redeem_vip_invitation,
--      consumer_is_vip_for_money (no caller since #5370).
--   2. The Stripe guard trigger on place_payment_settings is recreated
--      without voucher_vip in its UPDATE OF list (a trigger column blocks the
--      column drop; its function stopped reading it in #5370).
--   3. VIP columns: consumers.guest_class (generated from two VIP columns),
--      guest_class_set_at/_by/_note, vip_partner_id, vip_invited_at,
--      vip_invitation_code_id, instagram_vip_status, instagram_vip_checked_at;
--      consumer_instagram_claims.vip_check; place_payment_settings.voucher_vip;
--      cashback_defaults and place_cashback_settings returning_vip_bps,
--      welcome_vip_bps. Their checks, foreign keys and consumers_vip_partner_id_idx
--      go with them. Then the tables vip_invitation_attempts,
--      vip_invitation_codes, vip_partners.
--   4. wallet_purchases_voucher_check loses 'voucher_vip';
--      wallet_entries_reason_chk loses 'welcome_vip' and 'returning_vip'.
--   5. The five people readers (place_recent_likers, place_activity_feed,
--      place_activity_history_by, place_activity_people, place_views_log)
--      lose their always-null guest_class output column: drop + create, same
--      arguments, same body minus that column, same comment and grants
--      (service_role only). No Edge Function reads guest_class since #5370.
--   6. Split bills: triggers pay_tabs_split_guard and pay_tabs_follow_shares
--      and their functions, pay_tab_left, and the columns pay_tabs.parent_tab_id,
--      split_at, split_ways, origin. Every index and constraint naming them is
--      dropped by name first; what must survive is recreated without the
--      origin predicate (every tab is a guest's):
--        pay_tabs_verified_chk  check (verified_at is null or verified_key_hash is not null)
--        pay_tabs_guest_request unique (consumer_id, place_id, pay_request_id)
--        pay_tabs_guest_open    (consumer_id, livemode) where verified_at is null
--        pay_tabs_guest_expiry  (expires_at) where status = 'paying'
--      Not recreated: pay_tabs_one_open (waiter tabs only), pay_tabs_guest_close
--      (the same index as pay_tabs_guest_expiry), pay_tabs_parent_idx,
--      pay_tabs_origin_check, pay_tabs_share_not_split, pay_tabs_split_ways_check,
--      pay_tabs_parent_tab_id_fkey.
--   7. place_visit_rows loses its always-null/zero parent_tab_id, split_at,
--      shares, shares_total_cents columns (drop + create; its readers
--      place_monitor_list, place_customers and business-web-list-place-monitor
--      name other columns only). place_monitor_list's constant 'split',
--      'shares', 'shares_total_cents' keys stay: web-business reads them.
--   8. place_charges_sweep (the settle cron calls wallet_expire_outside since
--      #5369).
--
-- admin_reset_database truncates every table not in admin_reset_preserve and
-- names none of these objects: no change.
--
-- Rollback: there is no data to restore (every dropped column and table was
-- empty or held only its default). Re-run the previous definitions: tables and
-- columns from their creating migrations (vip_partners 20261118*, the VIP and
-- split migrations they cite), the functions from 20261203001000 /
-- 20261203002000 and their earlier migrations, the trigger from
-- 20261128230000_offers_one_package, and the indexes and checks listed above.

-- ── 1. VIP functions ────────────────────────────────────────────────────────
drop function public.admin_remove_vip(uuid);
drop function public.consumer_redeem_vip_invitation(uuid, text, boolean);
drop function public.consumer_is_vip_for_money(uuid, boolean);

-- ── 2. The Stripe guard trigger, without voucher_vip ────────────────────────
drop trigger place_payment_settings_stripe_guard on public.place_payment_settings;
create trigger place_payment_settings_stripe_guard
  before insert or update of pay_cards, prepayments, loyalty_cards, voucher_200, voucher_1000, voucher_5000, voucher_welcome
  on public.place_payment_settings
  for each row execute function public.place_payment_settings_stripe_guard();

-- ── 3. VIP columns and tables ───────────────────────────────────────────────
alter table public.consumers
  drop column guest_class,
  drop column guest_class_set_at,
  drop column guest_class_set_by,
  drop column guest_class_note,
  drop column vip_partner_id,
  drop column vip_invited_at,
  drop column vip_invitation_code_id,
  drop column instagram_vip_status,
  drop column instagram_vip_checked_at;

alter table public.consumer_instagram_claims drop column vip_check;
alter table public.place_payment_settings drop column voucher_vip;
alter table public.cashback_defaults drop column returning_vip_bps, drop column welcome_vip_bps;
alter table public.place_cashback_settings drop column returning_vip_bps, drop column welcome_vip_bps;

drop table public.vip_invitation_attempts;
drop table public.vip_invitation_codes;
drop table public.vip_partners;

-- ── 4. The VIP voucher and cashback reasons ─────────────────────────────────
alter table public.wallet_purchases drop constraint wallet_purchases_voucher_check;
alter table public.wallet_purchases add constraint wallet_purchases_voucher_check
  check (voucher is null or voucher = any (array['voucher_200', 'voucher_1000', 'voucher_5000', 'voucher_welcome']));

alter table public.wallet_entries drop constraint wallet_entries_reason_chk;
alter table public.wallet_entries add constraint wallet_entries_reason_chk
  check (reason is null
    or (kind = 'reversal' and reason = any (array['refund', 'dispute_lost', 'credit_refund']))
    or (kind = 'cashback' and reason = any (array['welcome', 'returning'])));

-- ── 5. The people readers lose guest_class ──────────────────────────────────
-- contract-drop-ok: #5370
drop function public.place_recent_likers(uuid[], integer);
CREATE FUNCTION public.place_recent_likers(p_place_ids uuid[], p_limit integer DEFAULT 3)
 RETURNS TABLE(place_id uuid, created_at timestamp with time zone, avatar_url text, sex text, birth_year integer, total bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.place_id, t.created_at, t.avatar_url, t.sex, t.birth_year, t.total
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
  'MESITA-5226, MESITA-5344: Home''s like bar. Per place (up to 100), the non-private likers (at most 5), the newest with a photo first, then the newest without one: photo, sex, birth year, and the place''s total. No id, no name. service_role only.';
revoke all on function public.place_recent_likers(uuid[], integer) from public, anon, authenticated;
grant execute on function public.place_recent_likers(uuid[], integer) to service_role;

-- contract-drop-ok: #5370
drop function public.place_activity_feed(integer, timestamp with time zone, uuid);
CREATE FUNCTION public.place_activity_feed(p_limit integer DEFAULT 200, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_place_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(consumer_id uuid, place_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, lat double precision, lng double precision, birth_year integer, sex text)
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
revoke all on function public.place_activity_feed(integer, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.place_activity_feed(integer, timestamptz, uuid) to service_role;

-- contract-drop-ok: #5370
drop function public.place_activity_history_by(uuid, text, timestamp with time zone, integer);
CREATE FUNCTION public.place_activity_history_by(p_place_id uuid, p_kind text, p_at timestamp with time zone, p_limit integer DEFAULT 200)
 RETURNS TABLE(consumer_id uuid, place_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, birth_year integer, sex text)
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
revoke all on function public.place_activity_history_by(uuid, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.place_activity_history_by(uuid, text, timestamptz, integer) to service_role;

-- contract-drop-ok: #5370
drop function public.place_activity_people(uuid, integer);
CREATE FUNCTION public.place_activity_people(p_place_id uuid, p_limit integer DEFAULT 5)
 RETURNS TABLE(consumer_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, total bigint)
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
         null::integer, c.plan,
         count(*) over () as total
    from latest l
    join public.consumers c on c.id = l.consumer_id
   order by l.created_at desc
   limit greatest(p_limit, 1)
$function$;
comment on function public.place_activity_people(uuid, integer) is
  'The place profile''s people line: the latest like of each Public member, first name, with photo and handle at the instagram level (MESITA-5222), newest first, with the total. service_role only.';
revoke all on function public.place_activity_people(uuid, integer) from public, anon, authenticated;
grant execute on function public.place_activity_people(uuid, integer) to service_role;

-- contract-drop-ok: #5370
drop function public.place_views_log(uuid, timestamp with time zone, integer, text);
CREATE FUNCTION public.place_views_log(p_place_id uuid, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 31, p_customer text DEFAULT NULL::text)
 RETURNS TABLE(consumer_id uuid, kind text, created_at timestamp with time zone, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, customer text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.consumer_id, e.kind, e.created_at,
         c.first_name,
         c.avatar_url,
         case when c.id is not null then public.place_shown_handle(c) end,
         case when v.named then c.instagram_followers_count end,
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
revoke all on function public.place_views_log(uuid, timestamptz, integer, text) from public, anon, authenticated;
grant execute on function public.place_views_log(uuid, timestamptz, integer, text) to service_role;

-- ── 6. Split bills and waiter tabs ──────────────────────────────────────────
drop trigger pay_tabs_split_guard on public.pay_tabs;
drop trigger pay_tabs_follow_shares on public.pay_tabs;
drop function public.pay_tabs_split_guard();
drop function public.pay_tabs_follow_shares();
drop function public.pay_tab_left(uuid, boolean, uuid);

drop index public.pay_tabs_one_open;
drop index public.pay_tabs_guest_close;
drop index public.pay_tabs_parent_idx;
drop index public.pay_tabs_guest_request;
drop index public.pay_tabs_guest_open;
drop index public.pay_tabs_guest_expiry;
alter table public.pay_tabs
  drop constraint pay_tabs_verified_chk,
  drop constraint pay_tabs_origin_check,
  drop constraint pay_tabs_share_not_split,
  drop constraint pay_tabs_split_ways_check,
  drop constraint pay_tabs_parent_tab_id_fkey;

-- contract-drop-ok: #5368
alter table public.pay_tabs
  drop column parent_tab_id,
  drop column split_at,
  drop column split_ways,
  drop column origin;

alter table public.pay_tabs add constraint pay_tabs_verified_chk
  check (verified_at is null or verified_key_hash is not null);
create unique index pay_tabs_guest_request on public.pay_tabs (consumer_id, place_id, pay_request_id);
create index pay_tabs_guest_open on public.pay_tabs (consumer_id, livemode) where verified_at is null;
create index pay_tabs_guest_expiry on public.pay_tabs (expires_at) where status = 'paying';

-- ── 7. place_visit_rows without the split columns ───────────────────────────
-- contract-drop-ok: #5368
drop function public.place_visit_rows(uuid, boolean);
CREATE FUNCTION public.place_visit_rows(p_place_id uuid, p_livemode boolean)
 RETURNS TABLE(id uuid, consumer_id uuid, at timestamp with time zone, status text, bill_cents integer, tip_cents integer, credit_cents integer, cash_bill_cents integer, cash_tip_cents integer, card_bill_cents integer, card_tip_cents integer, ticket text, waiter_name text, refunded_cents bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- A Visit is a paid bill the waiter signed (MESITA-5456: every tab is a
  -- guest's; none is split).
  select t.id, t.consumer_id, coalesce(t.paid_at, t.created_at),
         t.status, t.bill_cents, t.tip_cents,
         coalesce(t.credit_cents, 0), coalesce(t.cash_bill_cents, 0), coalesce(t.cash_tip_cents, 0),
         coalesce(t.card_bill_cents, 0), coalesce(t.card_tip_cents, 0),
         t.ticket, t.waiter_name,
         (select coalesce(sum(p.refunded_cents + p.credit_refunded_cents), 0)::bigint
            from public.wallet_payments p where p.tab_id = t.id and p.paid_at is not null)
    from public.pay_tabs t
   where t.place_id = p_place_id and t.livemode = p_livemode
     and t.status = 'paid' and t.verified_at is not null
$function$;
comment on function public.place_visit_rows(uuid, boolean) is
  'MESITA-4682: the one rule for which bills are Business Visits (paid and verified by the waiter), with settlement and refunds. MESITA-5458: no split columns. service_role only.';
revoke all on function public.place_visit_rows(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_visit_rows(uuid, boolean) to service_role;

-- ── 8. The old settle sweep ─────────────────────────────────────────────────
drop function public.place_charges_sweep();

-- ── Proof ───────────────────────────────────────────────────────────────────
do $proof$
declare
  v_left text;
begin
  select string_agg(n, ', ') into v_left
    from (
      select x.n from unnest(array['vip_invitation_attempts', 'vip_invitation_codes', 'vip_partners']) x(n)
       where to_regclass('public.' || x.n) is not null
      union all
      select p.oid::regprocedure::text from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.proname in ('admin_remove_vip', 'consumer_redeem_vip_invitation', 'consumer_is_vip_for_money',
                           'pay_tabs_split_guard', 'pay_tabs_follow_shares', 'pay_tab_left', 'place_charges_sweep')
      union all
      select a.attrelid::regclass || '.' || a.attname from pg_attribute a
       where not a.attisdropped
         and (a.attrelid, a.attname) in (
           ('public.consumers'::regclass, 'guest_class'), ('public.consumers'::regclass, 'guest_class_set_at'),
           ('public.consumers'::regclass, 'guest_class_set_by'), ('public.consumers'::regclass, 'guest_class_note'),
           ('public.consumers'::regclass, 'vip_partner_id'), ('public.consumers'::regclass, 'vip_invited_at'),
           ('public.consumers'::regclass, 'vip_invitation_code_id'), ('public.consumers'::regclass, 'instagram_vip_status'),
           ('public.consumers'::regclass, 'instagram_vip_checked_at'),
           ('public.consumer_instagram_claims'::regclass, 'vip_check'),
           ('public.place_payment_settings'::regclass, 'voucher_vip'),
           ('public.cashback_defaults'::regclass, 'returning_vip_bps'), ('public.cashback_defaults'::regclass, 'welcome_vip_bps'),
           ('public.place_cashback_settings'::regclass, 'returning_vip_bps'), ('public.place_cashback_settings'::regclass, 'welcome_vip_bps'),
           ('public.pay_tabs'::regclass, 'parent_tab_id'), ('public.pay_tabs'::regclass, 'split_at'),
           ('public.pay_tabs'::regclass, 'split_ways'), ('public.pay_tabs'::regclass, 'origin'))
      union all
      select 'body of ' || p.oid::regprocedure::text from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.prosrc ~ '(guest_class|vip_partner|vip_invit|instagram_vip|vip_check|voucher_vip|(returning|welcome)_vip|is_vip_for_money|admin_remove_vip|parent_tab_id|split_at|split_ways|pay_tab_left|pay_tabs_split_guard|pay_tabs_follow_shares|place_charges_sweep)'
      union all
      select 'pg_get_functiondef of ' || p.oid::regprocedure::text from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
         and p.proname in ('place_recent_likers', 'place_activity_feed', 'place_activity_history_by',
                           'place_activity_people', 'place_views_log', 'place_visit_rows')
         and pg_get_function_result(p.oid) ~ '(guest_class|parent_tab_id|split_at|shares)'
      union all
      select 'cron job ' || j.jobname from cron.job j
       where j.command ~ '(place_charges_sweep|pay_tab_left|vip)'
    ) left_over(n);
  if v_left is not null then
    raise exception 'MESITA-5458: still present: %', v_left;
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'pay_tabs_guest_request'
                   and indexdef like 'CREATE UNIQUE INDEX%' and indexdef not like '%WHERE%') then
    raise exception 'MESITA-5458: pay_tabs_guest_request is not the unique (consumer_id, place_id, pay_request_id)';
  end if;
end
$proof$;
