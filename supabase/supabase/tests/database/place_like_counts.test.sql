-- MESITA-5587 — a place's stored like count stays in step with its likes.
-- place_like_counts holds, per place, the likes that place_recent_likers and
-- place_activity_people show: kind 'saved', not quiet, by a member who is not
-- deleted and not private. A like, an unlike, a like turned quiet, a member
-- gone private, a closed account and a hard-deleted one each move it by
-- exactly one; the recount repairs a wrong count; both readers answer it.
-- (Two likes at once: place_like_counts_concurrent.test.sql.)

begin;

create extension if not exists pgtap with schema public;

select plan(24);

-- The stored count of the probe place (0 when it has no row).
create function pg_temp.stored(p_place uuid default '00000000-0000-4000-8000-000000015587') returns integer
language sql as $$
  select coalesce((select likes from public.place_like_counts where place_id = p_place), 0);
$$;

-- Every place whose stored count differs from its shown likes, counted afresh.
create function pg_temp.out_of_step() returns setof uuid language sql as $$
  with truth as (
    select a.place_id, count(*)::integer as likes
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.kind = 'saved' and not a.quiet
       and c.deleted_at is null
       and public.consumer_social_level(c) <> 'private'
     group by a.place_id
  )
  select coalesce(t.place_id, k.place_id)
    from truth t
    full join public.place_like_counts k on k.place_id = t.place_id
   where coalesce(t.likes, 0) <> coalesce(k.likes, 0);
$$;

select is_empty('select pg_temp.out_of_step()',
  'after the backfill every place''s stored count equals its shown likes');

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5587'), ('00000000-0000-4000-8000-0000000b5587'),
  ('00000000-0000-4000-8000-0000000c5587'), ('00000000-0000-4000-8000-0000000d5587'),
  ('00000000-0000-4000-8000-0000000e5587');
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8000-0000000a5587', 'Ana', 1990),
  ('00000000-0000-4000-8000-0000000b5587', 'Beto', 1985),
  ('00000000-0000-4000-8000-0000000c5587', 'Cata', 1992),
  ('00000000-0000-4000-8000-0000000d5587', 'Dani', 1991),
  ('00000000-0000-4000-8000-0000000e5587', 'Eli', 1993);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015587', 'mesita-5587-probe', 'active', 'generating', 'MXN', 'Count Probe'),
  ('00000000-0000-4000-8000-000000025587', 'mesita-5587-other', 'active', 'generating', 'MXN', 'Count Other');

select is(pg_temp.stored(), 0, 'a place nobody liked counts zero');

-- ━━━ A like, a view, a quiet save ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.place_activity (consumer_id, place_id, kind, created_at) values
  ('00000000-0000-4000-8000-0000000a5587', '00000000-0000-4000-8000-000000015587', 'saved', now() - interval '1 minute'),
  ('00000000-0000-4000-8000-0000000b5587', '00000000-0000-4000-8000-000000015587', 'saved', now() - interval '2 minutes'),
  ('00000000-0000-4000-8000-0000000c5587', '00000000-0000-4000-8000-000000015587', 'saved', now() - interval '3 minutes'),
  ('00000000-0000-4000-8000-0000000d5587', '00000000-0000-4000-8000-000000015587', 'saved', now() - interval '4 minutes'),
  ('00000000-0000-4000-8000-0000000e5587', '00000000-0000-4000-8000-000000015587', 'viewed', now());
select is(pg_temp.stored(), 4, 'four likes count four; a view is not a like');

insert into public.place_activity (consumer_id, place_id, kind, quiet) values
  ('00000000-0000-4000-8000-0000000e5587', '00000000-0000-4000-8000-000000015587', 'saved', true);
select is(pg_temp.stored(), 4, 'a quiet save does not count');

select is(
  (select max(total)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000015587']::uuid[])),
  4, 'place_recent_likers answers the stored total, the same number it counted before');
select is(
  (select max(total)::int from public.place_activity_people('00000000-0000-4000-8000-000000015587')),
  4, 'place_activity_people answers the stored total');

-- ━━━ Each change moves it by exactly one ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_activity set created_at = now()
 where consumer_id = '00000000-0000-4000-8000-0000000a5587' and kind = 'saved';
select is(pg_temp.stored(), 4, 'liking a place already liked moves only the time');

delete from public.place_activity
 where consumer_id = '00000000-0000-4000-8000-0000000d5587' and kind = 'saved';
select is(pg_temp.stored(), 3, 'an unlike takes one off');

update public.place_activity set quiet = true
 where consumer_id = '00000000-0000-4000-8000-0000000c5587' and kind = 'saved';
select is(pg_temp.stored(), 2, 'a like turned quiet takes one off');

update public.place_activity set quiet = false
 where consumer_id = '00000000-0000-4000-8000-0000000e5587' and kind = 'saved';
select is(pg_temp.stored(), 3, 'a quiet save made a real like adds one');

update public.consumers set social_private = true where id = '00000000-0000-4000-8000-0000000e5587';
select is(pg_temp.stored(), 2, 'a member who goes private takes their like off');
update public.consumers set social_private = false where id = '00000000-0000-4000-8000-0000000e5587';
select is(pg_temp.stored(), 3, 'and puts it back when public again');

update public.consumers set birth_year = extract(year from now() at time zone 'utc')::int - 17
 where id = '00000000-0000-4000-8000-0000000e5587';
select is(pg_temp.stored(), 2, 'a possible minor''s like does not count');

insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-0000000e5587', '00000000-0000-4000-8000-000000025587', 'saved');
select is(pg_temp.stored('00000000-0000-4000-8000-000000025587'), 0,
  'a like by a private member never counts');

-- A closed account (history: soft delete) and a hard-deleted one.
insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-0000000a5587', '00000000-0000-4000-8000-000000025587', 'saved'),
  ('00000000-0000-4000-8000-0000000b5587', '00000000-0000-4000-8000-000000025587', 'saved');
update public.consumers set deleted_at = now() where id = '00000000-0000-4000-8000-0000000a5587';
select is(
  array[pg_temp.stored(), pg_temp.stored('00000000-0000-4000-8000-000000025587')],
  array[1, 1], 'a closed account takes one off every place it liked');

delete from public.place_activity where consumer_id = '00000000-0000-4000-8000-0000000a5587';
select is(
  array[pg_temp.stored(), pg_temp.stored('00000000-0000-4000-8000-000000025587')],
  array[1, 1], 'and its rows, removed afterwards, are not taken off twice');

delete from public.consumers where id = '00000000-0000-4000-8000-0000000b5587';
select is(
  array[pg_temp.stored(), pg_temp.stored('00000000-0000-4000-8000-000000025587')],
  array[0, 0], 'a hard-deleted account takes one off every place it liked, once');

select is_empty('select pg_temp.out_of_step()',
  'after all of it every place''s stored count still equals its shown likes');
select is(public.place_like_counts_recount(), 0, 'so a recount changes nothing');

-- ━━━ The counter never refuses a like, and the recount repairs ━━━━━━━━━━━━━━

update public.place_activity set quiet = false
 where consumer_id = '00000000-0000-4000-8000-0000000c5587' and kind = 'saved';
update public.place_like_counts set likes = 0 where place_id = '00000000-0000-4000-8000-000000015587';
select lives_ok(
  $$delete from public.place_activity
     where consumer_id = '00000000-0000-4000-8000-0000000c5587' and kind = 'saved'$$,
  'an unlike on a count already at zero still goes through');
select is(pg_temp.stored(), 0, 'and the count stays at zero');

insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-0000000c5587', '00000000-0000-4000-8000-000000015587', 'saved'),
  ('00000000-0000-4000-8000-0000000d5587', '00000000-0000-4000-8000-000000015587', 'saved');
update public.place_like_counts set likes = 99 where place_id = '00000000-0000-4000-8000-000000015587';
insert into public.place_like_counts (place_id, likes) values ('00000000-0000-4000-8000-000000025587', 7)
on conflict (place_id) do update set likes = 7;
select is(public.place_like_counts_recount(), 2, 'the recount fixes the two wrong counts');
select is(
  array[pg_temp.stored(), pg_temp.stored('00000000-0000-4000-8000-000000025587')],
  array[2, 0], 'to the likes each place really shows');

-- ━━━ Who may touch it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_like_counts'::regclass)
    and not has_table_privilege('anon', 'public.place_like_counts', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_like_counts', 'SELECT')
    and not has_function_privilege('anon', 'public.place_like_counts_recount()', 'execute')
    and not has_function_privilege('authenticated', 'public.place_like_counts_recount()', 'execute')
    and has_function_privilege('service_role', 'public.place_like_counts_recount()', 'execute'),
  'place_like_counts is EF-only and only service_role may recount'
);

select * from finish();
rollback;
