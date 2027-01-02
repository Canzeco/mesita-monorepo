-- MESITA-8233 — no guest Instagram (Pato, 2027-01-02: "REMOVE INSTAGRAM FOR
-- GUESTS.").
--
--   1. The weekly cron that renewed Mesita's Meta token stops.
--   2. consumer_social_level answers private or public. "instagram" is gone.
--   3. place_shown_handle answers null for everyone.
--   4. place_guest_face, a guest on Business' Live, Customers and bills,
--      answers their photo only.
--   5. place_views_page, Business' Opens and Likes, reads no handle.
--
-- NOTHING STORED CHANGES: no row, table, column or vault secret is touched, and
-- closing an account still erases consumer_instagram. Restaurants' Instagram is
-- not here.
--
-- SAME SIGNATURES. The Edge Functions live until this merge deploys still read
-- these functions and columns (supabase/CLAUDE.md#contract-drops), so the
-- instagram columns of place_views_page stay and answer null, and
-- place_shown_handle stays. Nothing reads them after the deploy. They go with
-- the tables, in the follow-up that waits on Pato, and so do the functions
-- nobody calls any more: consumer_instagram_prove, consumer_instagram_set_handle,
-- service_instagram_token and service_instagram_token_set.
--
-- Rollback: schedule refresh-instagram-token as 20261203040000_cron_function_names.sql had
-- it, and recreate the four functions from 20261204160000, 20270126101100 and
-- 20270212003000.

-- ━━━ 1. The token cron ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select cron.unschedule(jobid) from cron.job where jobname = 'refresh-instagram-token';

-- ━━━ 2. Private or public ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.consumer_social_level(c public.consumers)
returns text
language sql
stable
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case
           when c.is_test_guest
             or c.social_private
             or c.birth_year is null
             or extract(year from now() at time zone 'utc')::integer - c.birth_year < 19
             then 'private'
           else 'public'
         end
$function$;

comment on function public.consumer_social_level(public.consumers) is
  'What others may see of a member, one of two: private (by choice, under 18, no birth year, the test guest) or public (first name, age and sex). MESITA-8233 removed the third, instagram. service_role only.';

-- ━━━ 3. No handle is shown ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_shown_handle(c public.consumers)
returns text
language sql
stable
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select null::text
$function$;

comment on function public.place_shown_handle(public.consumers) is
  'Null for everyone since MESITA-8233: no place sees a guest''s Instagram. Nothing calls it; it is dropped with consumer_instagram.';

-- ━━━ 4. A guest's face ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_guest_face(p_consumer_id uuid)
returns jsonb
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case when c.id is null then null else jsonb_build_object(
           'avatar_url', case when public.place_like_shown(c) then c.avatar_url end) end
    from (select 1) one
    left join public.consumers c on c.id = p_consumer_id
$function$;

comment on function public.place_guest_face(uuid) is
  'A guest as a place''s team sees them: avatar_url, null unless the guest is public to others (place_like_shown). Null for no guest. Never their Instagram (MESITA-8233). service_role only.';

-- ━━━ 5. Business' Opens and Likes ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_views_page(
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
         null::text,
         null::integer,
         w.plan,
         true,
         false,
         case when not p.private then public.place_customer_key(p_place_id, p.consumer_id) end,
         p.anonymous_id,
         p.id
    from page p
    -- No member is read for a private or a signed-out row: every column of w is
    -- null. The limit makes it one key lookup a row, never a scan.
    left join lateral (
      select c.first_name, c.avatar_url, c.plan
        from public.consumers c
       where c.id = p.consumer_id
       limit 1
    ) w on true
   order by p.at desc, p.private, p.id
$function$;

comment on function public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text) is
  'MESITA-8185: Business'' Opens (p_kind viewed) or Likes (saved), one read a page, newest first. A Public member with name, photo, customer key and exact time; a signed-out open with no person. Anyone else by consumer_social_level is a row with private true, the kind and created_at cut to its UTC day, every other column null, after that day''s other rows and only once the day is over; none with p_customer. The page after a row: p_before with p_before_id, or, after a private row, p_before with p_before_private, how many private rows of that day were read. No closed account. The instagram columns are always empty (MESITA-8233). service_role only.';
