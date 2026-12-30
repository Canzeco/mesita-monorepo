-- MESITA-8185 — a place's team never learns which Private member opened or liked
-- it. In Business' Opens and Likes such a row is its kind and its UTC day, after
-- that day's other rows and once the day is over; a private like makes nobody a
-- customer. Money keeps the name.
--
-- place_views_page, place_views_log, place_customers and place_customer_id write
-- consumer_social_level's rule as a join, for speed. The parity tests below are
-- what keep them one rule.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

create function pg_temp.member(n integer) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-0000818500' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.place(n integer) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-0000818510' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.key(n integer) returns text language sql stable as
$$ select public.place_customer_key(pg_temp.place(1), pg_temp.member(n)) $$;

-- 1 Public · 2 Public with Instagram · 3 Private, everything filled in ·
-- 4 under 18 (18 by the year) · 5 no birth year · 6 test guest · 7 deleted ·
-- 8 Private and deleted · 9 just 18 for sure (19 by the year), Public.
insert into auth.users (id) select pg_temp.member(n) from generate_series(1, 9) n;
insert into public.consumers (id, first_name, avatar_url, sex, birth_year, social_private, is_test_guest, deleted_at)
select pg_temp.member(n), 'Name' || n, 'https://example.test/' || n || '.jpg', 'female',
       case n when 5 then null
              when 4 then extract(year from now() at time zone 'utc')::int - 18
              when 9 then extract(year from now() at time zone 'utc')::int - 19
              else 1990 end,
       n in (3, 8), n = 6, case when n in (7, 8) then now() end
  from generate_series(1, 9) n;
insert into public.consumer_instagram (consumer_id, instagram_handle, instagram_followers_count, instagram_verified_at, instagram_synced_at, instagram_handle_shown)
select pg_temp.member(n), 'handle.8185.' || n, 500, now(), now(), true from unnest(array[2, 3]) n;
insert into public.places (id, slug, status, content_status, currency, name)
select pg_temp.place(n), 'mesita-8185-probe-' || n, 'active', 'generating', 'MXN', 'Owner Probe ' || n
  from generate_series(1, 2) n;

-- Everybody opens place 1 on 20 December, one a minute, and likes it an hour
-- later. A signed-out visitor opens it too.
insert into public.place_events (consumer_id, place_id, kind, created_at)
select pg_temp.member(n), pg_temp.place(1), 'viewed', '2026-12-20 15:00:00+00'::timestamptz + n * interval '1 minute'
  from generate_series(1, 9) n;
insert into public.place_events (consumer_id, place_id, kind, created_at, anonymous_id)
values (null, pg_temp.place(1), 'viewed', '2026-12-20 15:30:00+00', '4f2a91aa-0000-4000-8000-000000008185');
insert into public.place_activity (consumer_id, place_id, kind, created_at)
select pg_temp.member(n), pg_temp.place(1), 'saved', '2026-12-20 16:00:00+00'::timestamptz + n * interval '1 minute'
  from generate_series(1, 9) n;

create temp view pages as
  select k as list, p.* from unnest(array['viewed', 'saved']) k, public.place_views_page(pg_temp.place(1), k, 200) p;

-- ── Who is named ─────────────────────────────────────────────────────────────

select results_eq(
  $$select list, consumer_id from pg_temp.pages where consumer_id is not null order by 1, 2$$,
  $$select k, c.id from unnest(array['saved', 'viewed']) k, public.consumers c
     where c.id in (select pg_temp.member(n) from generate_series(1, 9) n)
       and c.deleted_at is null and public.consumer_social_level(c) <> 'private' order by 1, 2$$,
  'Opens and Likes name exactly the members consumer_social_level calls Public'
);
select results_eq(
  $$select list, count(*)::int from pg_temp.pages where private group by 1 order by 1$$,
  $$values ('saved', 4), ('viewed', 4)$$,
  'Private, under 18, no birth year and the test guest are each a private row; a deleted account is none'
);
select ok(
  (select bool_and(first_name = 'Name2' and avatar_url is not null and instagram_handle = 'handle.8185.2' and customer = pg_temp.key(2)
                   and event_id is not null and not private
                   and created_at = case list when 'viewed' then '2026-12-20 15:02:00+00'::timestamptz else '2026-12-20 16:02:00+00' end)
     from pg_temp.pages where consumer_id = pg_temp.member(2))
    and (select bool_and(first_name = 'Name1' and avatar_url is not null and instagram_handle is null and anonymous and customer = pg_temp.key(1))
           from pg_temp.pages where consumer_id = pg_temp.member(1)),
  'a Public member shows as before: name, photo, key and exact time, the handle when shared'
);

-- ── What a private row carries ───────────────────────────────────────────────

select results_eq(
  $$select distinct jsonb_strip_nulls(to_jsonb(p) - 'list') from pg_temp.pages p where private order by 1$$,
  $$select jsonb_build_object('kind', k, 'private', true, 'anonymous', true, 'instagram', false,
                              'created_at', '2026-12-20 00:00:00+00'::timestamptz)
      from unnest(array['saved', 'viewed']) k order by 1$$,
  'a private row is its kind and its UTC day, the same for every private member: no id, key, event number or time'
);
select results_eq(
  $$select list, array_agg(private) from (select list, private from pg_temp.pages) x group by 1 order by 1$$,
  $$values ('saved', array[false, false, false, true, true, true, true]),
           ('viewed', array[false, false, false, false, true, true, true, true])$$,
  'private rows sit after their day''s other rows, so their place tells no hour'
);
select is(
  (select count(*)::int from generate_series(1, 9) n, unnest(array['viewed', 'saved']) k,
          public.place_views_page(pg_temp.place(1), k, 200, p_customer => pg_temp.key(n)) p
    where p.private or n not in (1, 2, 9)),
  0,
  'one guest''s events, by the key on their bills: never a private row, so the filter tells nothing'
);
select results_eq(
  $$select n, count(*)::int from generate_series(1, 9) n, public.place_views_page(pg_temp.place(1), 'viewed', 200, p_customer => pg_temp.key(n)) p group by 1 order by 1$$,
  $$values (1, 1), (2, 1), (9, 1)$$,
  'and a Public guest''s own opens still come by that key'
);
select is(
  (select count(*)::int from public.place_views_page(pg_temp.place(1), null, 200)), 0,
  'there is no list that mixes opens and likes: a private open beside a private like would be one person''s'
);

-- ── The read the live Edge Function calls until this one deploys ─────────────

select results_eq(
  $$select consumer_id, kind from public.place_views_log(pg_temp.place(1), null, 200) order by 1, 2$$,
  $$select consumer_id, kind from pg_temp.pages where not private order by 1, 2$$,
  'place_views_log leaves private rows out and lists the same Public ones'
);

-- ── As the profile is now ────────────────────────────────────────────────────

update public.consumers set social_private = false where id = pg_temp.member(3);
update public.consumers set social_private = true where id = pg_temp.member(1);
select ok(
  (select count(*) = 2 and bool_and(first_name = 'Name3' and customer = pg_temp.key(3)) from pg_temp.pages where consumer_id = pg_temp.member(3))
    and not exists (select 1 from pg_temp.pages where consumer_id = pg_temp.member(1) or first_name = 'Name1')
    and (select count(*) = 8 from pg_temp.pages where private),
  'the level is read now: Private to Public names past rows, Public to Private takes the name off them'
);
update public.consumers set social_private = (id = pg_temp.member(3)) where id in (pg_temp.member(1), pg_temp.member(3));

-- ── Paging ───────────────────────────────────────────────────────────────────

-- A second day, and events that share an instant, one at midnight.
insert into public.place_events (consumer_id, place_id, kind, created_at)
select pg_temp.member(n), pg_temp.place(1), 'viewed', at
  from generate_series(1, 6) n, unnest(array['2026-12-20 00:00:00+00', '2026-12-19 12:00:00+00', '2026-12-18 09:00:00+00']::timestamptz[]) at;

-- As the Edge Function pages: after a private row, its day and how many of it were read.
create function pg_temp.walk(p_size integer) returns setof text language plpgsql as $$
declare r record; got integer; at timestamptz; id bigint; skip integer; day timestamptz; pages integer := 0;
begin
  loop
    got := 0; pages := pages + 1;
    for r in select * from public.place_views_page(pg_temp.place(1), 'viewed', p_size, at, id, skip) loop
      got := got + 1;
      return next concat_ws('|', r.created_at, r.private, r.event_id);
      if r.private then
        skip := case when r.created_at = day then skip + 1 else 1 end;
        day := r.created_at;
      else
        skip := null; day := null;
      end if;
      -- Kept for the next call only: this loop's query already has its arguments.
      at := r.created_at; id := r.event_id;
    end loop;
    -- A cursor that goes nowhere fails the test, not the run.
    exit when got < p_size or pages > 100;
  end loop;
end $$;
select results_eq(
  format('select * from pg_temp.walk(%s)', size),
  $$select concat_ws('|', created_at, private, event_id) from pg_temp.pages where list = 'viewed'$$,
  format('%s rows a page: nothing skipped, repeated or moved', size)
) from unnest(array[1, 2, 3, 5]) size;
select is(
  (select count(*)::int from pg_temp.walk(1)), 26, 'and the walk is not empty'
);

-- ── Not before its day is over ───────────────────────────────────────────────

insert into public.place_activity (consumer_id, place_id, kind, created_at)
values (pg_temp.member(1), pg_temp.place(2), 'saved', now()),
       (pg_temp.member(3), pg_temp.place(2), 'saved', now()),
       (pg_temp.member(5), pg_temp.place(2), 'saved', date_trunc('day', now(), 'UTC') - interval '1 microsecond');
select results_eq(
  $$select consumer_id, private, created_at from public.place_views_page(pg_temp.place(2), 'saved')$$,
  $$values (pg_temp.member(1), false, now()), (null::uuid, true, date_trunc('day', now(), 'UTC') - interval '24 hours')$$,
  'a private like shows once its UTC day is over, a Public member''s at once'
);
select is(
  (select count(*)::int from public.place_views_events(pg_temp.place(2)) where kind = 'saved'), 3,
  'the count of likes, which names nobody, still has all three'
);

-- ── Customers ────────────────────────────────────────────────────────────────

-- Member 3, Private, also bought a voucher here, two days before the like.
insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, paid_at, created_at)
values (pg_temp.member(3), pg_temp.place(1), 20000, 'mxn', 'paid', 'acct_test_8185', 'voucher_200', 2000,
        '2026-12-18 12:00:00+00', '2026-12-18 12:00:00+00');
create temp view customers as
  select r from jsonb_array_elements(public.place_customers(pg_temp.place(1), false) -> 'rows') r;
select results_eq(
  $$select r ->> 'customer' from pg_temp.customers order by 1$$,
  $$select pg_temp.key(n) from unnest(array[1, 2, 3, 9]) n order by 1$$,
  'a like makes a customer of a Public member only; a Private one is there for what they bought'
);
select ok(
  (select r ->> 'guest_name' = 'Name3' and r ->> 'saved' = 'false' and (r ->> 'last_seen')::timestamptz = '2026-12-18 12:00:00+00'
     from pg_temp.customers where r ->> 'customer' = pg_temp.key(3)),
  'their row keeps the name, and tells neither the like nor its time'
);
-- Reporting a guest looks the key up. At place 2 member 3 only liked.
select results_eq(
  $$select p, n from generate_series(1, 2) p, generate_series(1, 9) n
     where public.place_customer_id(pg_temp.place(p), public.place_customer_key(pg_temp.place(p), pg_temp.member(n))) = pg_temp.member(n)
     order by 1, 2$$,
  $$values (1, 1), (1, 2), (1, 3), (1, 9), (2, 1)$$,
  'an old key finds a Private member by what they bought, never by a like: a report cannot say whether it stands'
);

-- ── Who may call ─────────────────────────────────────────────────────────────

select ok(
  not has_function_privilege('anon', 'public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text)', 'execute')
    and has_function_privilege('service_role', 'public.place_views_page(uuid, text, integer, timestamptz, bigint, integer, text)', 'execute'),
  'only the Edge Functions can run the read'
);

select * from finish();
rollback;
