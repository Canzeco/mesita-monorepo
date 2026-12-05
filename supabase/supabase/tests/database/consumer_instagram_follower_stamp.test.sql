-- MESITA-5589 — a guest's follower count is optional and is stored with the
-- time it was read, or not at all. A changed handle clears both.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5589'),
  ('00000000-0000-4000-8000-0000000b5589');
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8000-0000000a5589', 'Ana', 1990),
  ('00000000-0000-4000-8000-0000000b5589', 'Bea', 1990);

create function pg_temp.ig() returns public.consumer_instagram language sql as
  $$ select i from public.consumer_instagram i where consumer_id = '00000000-0000-4000-8000-0000000a5589' $$;
create function pg_temp.read(p_count integer) returns void language sql as $$
  update public.consumer_instagram
     set instagram_followers_count = p_count, instagram_synced_at = now()
   where consumer_id = '00000000-0000-4000-8000-0000000a5589' $$;

-- Saving a handle with no count known.
select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a5589', 'ana.5589');
select ok((pg_temp.ig()).instagram_followers_count is null and (pg_temp.ig()).instagram_synced_at is null,
  'a handle saved with no known count stores no count and no read time');

-- The pair.
select throws_ok(
  $$ update public.consumer_instagram set instagram_followers_count = 1200
      where consumer_id = '00000000-0000-4000-8000-0000000a5589' $$,
  '23514', null::text, 'a count without its read time is refused');
select throws_ok(
  $$ update public.consumer_instagram set instagram_synced_at = now()
      where consumer_id = '00000000-0000-4000-8000-0000000a5589' $$,
  '23514', null::text, 'a read time without a count is refused');
select throws_ok(
  $$ insert into public.consumer_instagram (consumer_id, instagram_followers_count)
     values ('00000000-0000-4000-8000-0000000b5589', 1200) $$,
  '23514', null::text, 'on a new row too');
select lives_ok($$ select pg_temp.read(1200) $$, 'the two together are stored');
select ok((pg_temp.ig()).instagram_followers_count = 1200 and (pg_temp.ig()).instagram_synced_at is not null,
  'the count with when it was read');

-- The same handle saved again keeps the read.
select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a5589', 'ana.5589', true);
select is((pg_temp.ig()).instagram_followers_count, 1200, 'saving the same handle again keeps the count');

-- A changed handle, by any writer.
select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a5589', 'ana.new');
select ok((pg_temp.ig()).instagram_followers_count is null and (pg_temp.ig()).instagram_synced_at is null,
  'a changed handle clears the count and its read time');
select pg_temp.read(900);
update public.consumer_instagram set instagram_handle = 'ana.direct'
 where consumer_id = '00000000-0000-4000-8000-0000000a5589';
select ok((pg_temp.ig()).instagram_followers_count is null and (pg_temp.ig()).instagram_synced_at is null,
  'a writer that changes only the handle clears them too');
select pg_temp.read(900);
update public.consumer_instagram
   set instagram_handle = 'ana.fresh', instagram_followers_count = 4000, instagram_synced_at = now() + interval '1 second'
 where consumer_id = '00000000-0000-4000-8000-0000000a5589';
select is((pg_temp.ig()).instagram_followers_count, 4000, 'a new handle saved with its own read keeps that read');

-- Disconnect and account deletion, as the functions live before this one
-- wrote them: the handle and the count cleared, the time not named.
update public.consumer_instagram
   set instagram_handle = null, instagram_followers_count = null, instagram_verified_at = null
 where consumer_id = '00000000-0000-4000-8000-0000000a5589';
select ok((pg_temp.ig()).instagram_followers_count is null and (pg_temp.ig()).instagram_synced_at is null,
  'a disconnect that names only the count clears the read time');

-- A count on a row with no handle, cleared alone.
insert into public.consumer_instagram (consumer_id, instagram_followers_count, instagram_synced_at)
values ('00000000-0000-4000-8000-0000000b5589', 300, now());
update public.consumer_instagram set instagram_followers_count = null
 where consumer_id = '00000000-0000-4000-8000-0000000b5589';
select ok((select instagram_synced_at is null from public.consumer_instagram
            where consumer_id = '00000000-0000-4000-8000-0000000b5589'),
  'a cleared count clears its read time');

select ok(
  (select convalidated from pg_constraint
    where conrelid = 'public.consumer_instagram'::regclass
      and conname = 'consumer_instagram_follower_stamp_check'),
  'the CHECK is validated: no stored row has one without the other');

select * from finish();
rollback;
