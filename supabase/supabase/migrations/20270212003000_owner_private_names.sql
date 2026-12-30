-- MESITA-8185 — a place's team no longer learns which Private member opened or
-- liked it (Pato, 2026-12-30).
--
--   1. place_views_page: one read of Business' Opens or Likes, a page at a
--      time. It replaces place_views_log.
--   2. place_views_log leaves private rows out, for the Edge Function live
--      until this one deploys (it would name them, or send their time whole).
--      Nothing calls it after that; a later migration drops it.
--   3. place_customers: a Private member's like makes nobody a customer, is not
--      said on their row, and does not move their last seen. A guest with a
--      bill, a voucher, a gift or credit here keeps their row and their name.
--   4. place_customer_id: a guest's key from before today finds nobody by a
--      Private member's like, so reporting that key cannot say the like stands.
--
-- WHO IS PRIVATE is consumer_social_level's rule, read now and never stored:
-- Private by choice, under 18, no birth year, the test guest. It is written as
-- a join on consumers, because that function runs once a row and Postgres
-- cannot inline it. place_views_private.test.sql holds the two together.
--
-- A PRIVATE ROW says its kind and its UTC day. Every other column is null, the
-- event's id and the customer key included. The real time never leaves this
-- function, not even for the cursor: the page after a private row starts from
-- its day and how many private rows of that day were already read
-- (p_before_private), which is only what the reader has on screen.
--
-- NOT BEFORE ITS DAY IS OVER, as in Social (MESITA-8173). Shown at once, it
-- would tell its minute to a team that reloads the page.
--
-- ORDER. By what a row shows: named and signed-out rows by their time, each
-- day's private rows after that day's others. So neither its place in the list
-- nor where a page ends tells its hour.
--
-- ONE KIND. A page is opens or likes, never both: in a list that mixes them, a
-- private open beside a private like would be one person's.
--
-- ONE GUEST. With p_customer no private row comes back: the key is on the
-- guest's bills, so the filter would say whose the rows are.
--
-- Unlike Social's, private rows have no "since": these events were already on
-- this page, with the name.
--
-- The counts (place_views_events, _days, _summary) do not change: they name
-- nobody.
--
-- Rollback: drop place_views_page and place_events_place_kind_idx; recreate place_views_log from 20270205162100
-- (search_path as in 20270211232600), place_customers from its last migration and
-- place_customer_id from 20270202210000.

-- ━━━ 1. A page of Opens or Likes ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- One kind's events of one place, newest first. Without it, Likes walks a busy
-- place's every open.
create index if not exists place_events_place_kind_idx
  on public.place_events (place_id, kind, created_at desc, id);

-- Two walks of that index, each ending at the page size. A private row can only
-- be on this page when its whole day is after the page's last other row, so the
-- second walk never goes below that.
--
-- enable_bitmapscan is off because the planner, which does not see the limit,
-- otherwise reads and sorts every event of the place to give 31 (measured on
-- 21,000 opens: 76,000 buffers before, 156 now).

create function public.place_views_page(
  p_place_id uuid,
  p_kind text,
  p_limit integer default 31,
  p_before timestamptz default null,
  p_before_id bigint default null,
  p_before_private integer default null,
  p_customer text default null
)
returns table(consumer_id uuid, kind text, created_at timestamptz, private boolean, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, customer text, anonymous_id uuid, event_id bigint)
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
set enable_bitmapscan to off
as $function$
  with k as (
    select least(greatest(p_limit, 1), 200) as n,
           -- After a private row of day D: the others before D. After another
           -- row: the private rows of its day and before.
           case when p_before is null then 'infinity'::timestamptz
                when p_before_private is not null then date_trunc('day', p_before, 'UTC')
                else p_before end as public_hi,
           least(date_trunc('day', now(), 'UTC'),
                 date_trunc('day', p_before, 'UTC') + interval '24 hours') as private_hi,
           -- Surely 18: this year minus the birth year is 19 or more.
           extract(year from now() at time zone 'utc')::integer - 19 as adult
  ),
  pub as materialized (
    select e.id, e.consumer_id, e.created_at as at, e.anonymous_id
      from public.place_events e
      left join public.consumers c on c.id = e.consumer_id
     where e.place_id = p_place_id
       and e.created_at <= (select public_hi from k)
       and e.kind = p_kind
       and (p_before is null
            or e.created_at < (select public_hi from k)
            or (p_before_private is null and e.id > p_before_id))
       and (e.consumer_id is null
            or (c.deleted_at is null
                and not c.is_test_guest
                and not c.social_private
                and c.birth_year <= (select adult from k)))
       -- place_customer_key, written out: that function runs once a row.
       and (p_customer is null
            or (e.consumer_id is not null and md5(p_place_id::text || ':' || e.consumer_id::text) = p_customer))
     order by e.created_at desc, e.id
     limit (select n from k)
  ),
  -- The day after the page's last row; everything when the rows end here.
  low as (
    select case when count(*) = (select n from k)
                then date_trunc('day', min(pub.at), 'UTC') + interval '24 hours'
                else '-infinity'::timestamptz end as at
      from pub
  ),
  priv as (
    select e.created_at as at
      from public.place_events e
      join public.consumers c on c.id = e.consumer_id
     where p_customer is null
       and e.place_id = p_place_id
       and e.kind = p_kind
       and e.created_at >= (select at from low)
       and e.created_at < (select private_hi from k)
       and c.deleted_at is null
       and (c.is_test_guest
            or c.social_private
            or (c.birth_year <= (select adult from k)) is not true)
     order by e.created_at desc, e.id desc
     limit (select n from k)
    offset greatest(coalesce(p_before_private, 0), 0)
  ),
  page as (
    select ev.*
      from (select pub.id, pub.consumer_id, pub.at, pub.anonymous_id, false as private from pub
            union all
            select null, null, date_trunc('day', priv.at, 'UTC'), null, true from priv) ev
     order by ev.at desc, ev.private, ev.id
     limit (select n from k)
  )
  select p.consumer_id, p_kind, p.at, p.private,
         w.first_name,
         w.avatar_url,
         case when w.shown then w.instagram_handle end,
         w.instagram_followers_count,
         w.plan,
         w.named is not true,
         w.named is true,
         case when not p.private then public.place_customer_key(p_place_id, p.consumer_id) end,
         p.anonymous_id,
         p.id
    from page p
    -- No member is read for a private or a signed-out row: every column of w is
    -- null. The limit makes it one key lookup a row, never a scan.
    left join lateral (
      select c.first_name, c.avatar_url, c.plan,
             i.instagram_handle, i.instagram_followers_count,
             i.instagram_handle_shown is true as shown,
             i.consumer_id is not null as named
        from public.consumers c
        left join public.consumer_instagram i
          on i.consumer_id = c.id
         and i.instagram_handle is not null
         and i.instagram_verified_at is not null
       where c.id = p.consumer_id
       limit 1
    ) w on true
   order by p.at desc, p.private, p.id
$function$;

comment on function public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text) is
  'MESITA-8185: Business'' Opens (p_kind viewed) or Likes (saved), one read a page, newest first. A Public member with name, photo, customer key and exact time, the handle when they share it; a signed-out open with no person. Anyone else by consumer_social_level is a row with private true, the kind and created_at cut to its UTC day, every other column null, after that day''s other rows and only once the day is over; none with p_customer. The page after a row: p_before with p_before_id, or, after a private row, p_before with p_before_private, how many private rows of that day were read. No closed account. service_role only.';
revoke all on function public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text) to service_role;

-- ━━━ 2. The read this replaces: no private rows ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_views_log(
  p_place_id uuid,
  p_before timestamptz default null,
  p_limit integer default 31,
  p_customer text default null,
  p_before_kind text default null,
  p_before_id bigint default null,
  p_kinds text[] default null
)
returns table(consumer_id uuid, kind text, created_at timestamptz, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, customer text, anonymous_id uuid, event_id bigint)
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select e.consumer_id, e.kind, e.created_at,
         c.first_name,
         c.avatar_url,
         case when i.instagram_handle_shown is true then i.instagram_handle end,
         i.instagram_followers_count,
         c.plan,
         i.consumer_id is null,
         i.consumer_id is not null,
         public.place_customer_key(p_place_id, e.consumer_id),
         e.anonymous_id,
         e.id
    from public.place_events e
    left join public.consumers c on c.id = e.consumer_id
    left join public.consumer_instagram i
      on i.consumer_id = c.id
     and i.instagram_handle is not null
     and i.instagram_verified_at is not null
   where e.place_id = p_place_id
     and (e.consumer_id is null
          or (c.deleted_at is null
              and not c.is_test_guest
              and not c.social_private
              and c.birth_year <= extract(year from now() at time zone 'utc')::integer - 19))
     -- order is created_at desc, kind, id: the cursor is the last row of the page
     and (p_before is null
          or e.created_at < p_before
          or (p_before_kind is not null and e.created_at = p_before
              and (e.kind > p_before_kind
                   or (e.kind = p_before_kind and p_before_id is not null and e.id > p_before_id))))
     and (p_kinds is null or e.kind = any(p_kinds))
     and (p_customer is null or public.place_customer_key(p_place_id, e.consumer_id) = p_customer)
   order by e.created_at desc, e.kind, e.id
   limit least(greatest(p_limit, 1), 200)
$function$;

comment on function public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[]) is
  'Replaced by place_views_page (MESITA-8185); a later migration drops it. Business'' log of opens, likes and shares, Public members and signed-out opens only: a Private member''s row is left out, never named. service_role only.';

-- ━━━ 3. Customers: a private like names nobody ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The body is 20270202000000's but for the two conditions on the like.

create or replace function public.place_customers(p_place_id uuid, p_livemode boolean, p_customer text DEFAULT NULL::text, p_before jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_owed bigint := (p_before ->> 'owed')::bigint;
  v_seen timestamptz := (p_before ->> 'last_seen')::timestamptz;
  v_key text := p_before ->> 'key';
  v_count integer;
  v_total bigint;
  v_rows jsonb;
  v_next jsonb;
  -- Surely 18: this year minus the birth year is 19 or more.
  v_adult integer := extract(year from now() at time zone 'utc')::integer - 19;
begin
  with seen as (
    select t.consumer_id, coalesce(t.paid_at, t.created_at) as at
      from public.pay_bills t
     where t.place_id = p_place_id and t.livemode = p_livemode and t.consumer_id is not null and t.status = 'paid'
    union all
    select p.consumer_id, coalesce(p.paid_at, p.created_at)
      from public.wallet_payments p
     where p.place_id = p_place_id and p.livemode = p_livemode and p.consumer_id is not null and p.paid_at is not null
    union all
    select v.consumer_id, v.paid_at
      from public.wallet_purchases v
     where v.place_id = p_place_id and v.livemode = p_livemode and v.consumer_id is not null and v.paid_at is not null
    union all
    select e.consumer_id, e.created_at
      from public.wallet_entries e
     where e.place_id = p_place_id and e.livemode = p_livemode and e.consumer_id is not null
    union all
    -- A like of the place makes a customer before any visit (MESITA-4682): a
    -- Public member's only (MESITA-8185).
    select a.consumer_id, a.created_at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id and c.deleted_at is null
       and not c.is_test_guest and not c.social_private and c.birth_year <= v_adult
     where a.place_id = p_place_id and a.kind = 'saved' and not a.quiet
  ), people as (
    select s.consumer_id,
           public.place_customer_key(p_place_id, s.consumer_id) as key,
           max(s.at) as last_seen,
           coalesce((select sum(e.amount_cents)
                       from public.wallet_entries e
                      where e.commerce_account_id = (select internal.commerce_account_open_id(p_place_id)) and e.livemode = p_livemode
                        and e.consumer_id = s.consumer_id), 0)::bigint as owed
      from seen s
     group by s.consumer_id
  ), totals as (
    select count(*)::int as n, coalesce(sum(owed), 0)::bigint as owed from people
  ), page as (
    select p.*
      from people p
     where (p_customer is null or p.key = p_customer)
       and (p_before is null
            or p.owed < v_owed
            or (p.owed = v_owed and (p.last_seen, p.key) < (v_seen, v_key)))
     order by p.owed desc, p.last_seen desc, p.key desc
     limit 51
  ), visits as (
    select * from public.place_visit_rows(p_place_id, p_livemode)
  ), named as (
    select page.*,
           row_number() over (order by page.owed desc, page.last_seen desc, page.key desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email,
           (not c.is_test_guest and not c.social_private and c.birth_year <= v_adult) is true
             and exists (select 1 from public.place_activity a
                    where a.place_id = p_place_id and a.consumer_id = page.consumer_id
                      and a.kind = 'saved' and not a.quiet) as saved,
           (select count(*)::int from visits v
             where v.consumer_id = page.consumer_id and v.status = 'paid') as visit_count,
           (select coalesce(sum(coalesce(v.bill_cents, 0) + coalesce(v.tip_cents, 0) - v.refunded_cents), 0)::bigint
              from visits v
             where v.consumer_id = page.consumer_id and v.status = 'paid') as spent,
           (select count(*)::int from public.wallet_purchases w
             where w.place_id = p_place_id and w.livemode = p_livemode and w.consumer_id = page.consumer_id
               and w.paid_at is not null and w.status <> 'refunded') as vouchers
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
  )
  select
    (select n from totals),
    (select owed from totals),
    coalesce(jsonb_agg(jsonb_build_object(
      'customer', n.key,
      'owed_cents', n.owed,
      'last_seen', n.last_seen,
      'guest_name', n.guest_name,
      'guest_email', n.guest_email,
      'face', public.place_guest_face(n.consumer_id),
      'saved', n.saved,
      'visits', n.visit_count,
      'spent_cents', greatest(n.spent, 0),
      'vouchers', n.vouchers
    ) order by n.n) filter (where n.n <= 50), '[]'::jsonb),
    (select jsonb_build_object('owed', x.owed, 'last_seen', x.last_seen, 'key', x.key)
       from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_count, v_total, v_rows, v_next
    from named n;

  return jsonb_build_object('count', v_count, 'owed_cents', v_total, 'rows', v_rows, 'next', v_next);
end $function$;

comment on function public.place_customers(uuid, boolean, text, jsonb) is
  'MESITA-4538: Business'' Customers. Guests with any money row at the place in this universe, and Public members who like it, what the place owes each (sum of their wallet_entries), last seen; plus the count and the total owed. A Private member''s like (consumer_social_level) neither lists them, nor shows on their row, nor moves their last seen (MESITA-8185). service_role only.';

-- ━━━ 4. The guest behind a key: not by a private like ━━━━━━━━━━━━━━━━━━━━━━━━
-- The body is 20270202210000's but for the join on the like.

create or replace function public.place_customer_id(p_place_id uuid, p_customer text)
 returns uuid
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select s.consumer_id
    from (select consumer_id from public.pay_bills where place_id = p_place_id
          union select consumer_id from public.wallet_payments where place_id = p_place_id
          union select consumer_id from public.wallet_purchases where place_id = p_place_id
          union select consumer_id from public.wallet_entries where place_id = p_place_id
          union select a.consumer_id
                  from public.place_activity a
                  join public.consumers c on c.id = a.consumer_id and c.deleted_at is null
                   and not c.is_test_guest and not c.social_private
                   and c.birth_year <= extract(year from now() at time zone 'utc')::integer - 19
                 where a.place_id = p_place_id and a.kind = 'saved' and not a.quiet) s
   where s.consumer_id is not null and public.place_customer_key(p_place_id, s.consumer_id) = p_customer
   limit 1;
$function$;

comment on function public.place_customer_id(uuid, text) is
  'MESITA-7148: the guest behind the key a place sees on Customers (place_customer_key), among the people place_customers lists: any money row here, or a Public member''s like (MESITA-8185). Null when none. service_role only: the id never goes back to the place.';
