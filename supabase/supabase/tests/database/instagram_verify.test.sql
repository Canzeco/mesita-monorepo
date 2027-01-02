-- MESITA-4858 — a handle is saved unverified; only a live, single-use code from
-- the matching account verifies it. MESITA-5455: VIP is deleted; the proof
-- never stores a follower count. Since MESITA-8233 no function calls any of this
-- and a saved handle is shown to nobody; the rows stay until Pato decides.

begin;

create extension if not exists pgtap with schema public;

select plan(24);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a4858'),
  ('00000000-0000-4000-8000-0000000b4858');
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8000-0000000a4858', 'Ana', 1990),
  ('00000000-0000-4000-8000-0000000b4858', 'Bea', 1990);

create function pg_temp.ana() returns public.consumers language sql as
  $$ select c from public.consumers c where id = '00000000-0000-4000-8000-0000000a4858' $$;
-- MESITA-5507: the Instagram row (no row reads as all null).
create function pg_temp.ig() returns public.consumer_instagram language sql as
  $$ select i from public.consumer_instagram i where consumer_id = '00000000-0000-4000-8000-0000000a4858' $$;
create function pg_temp.code(p_code text, p_age interval default '0') returns void language sql as $$
  insert into public.consumer_instagram_claims (consumer_id, handle, code, created_at)
  values ('00000000-0000-4000-8000-0000000a4858', 'ana.4858', p_code, now() - p_age)
  on conflict (consumer_id) do update set code = excluded.code,
    created_at = excluded.created_at, failed_reason = null $$;

select is(public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a4858', 'ana.4858'), true, 'a new handle starts shared (MESITA-6264: Public shows it)');
select ok((pg_temp.ig()).instagram_proved_at is null, 'and unverified');
select is(public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a4858', 'ana.4858', true), true, 'it can be shared unverified');
select is(public.consumer_social_level(pg_temp.ana()), 'public', 'a saved, shared handle is still only Public (MESITA-8233)');
select is(public.place_shown_handle(pg_temp.ana()), null, 'and is shown to nobody (MESITA-8233)');
select is((select count(*)::int from cron.job where command like '%instagram%'), 0, 'no scheduled job touches Instagram (MESITA-8233)');

select is((public.consumer_instagram_prove('MESITA-NOCODE', 'ana.4858') ->> 'code'), 'unknown', 'an unknown code proves nothing');
select pg_temp.code('MESITA-AAAAA2', '16 minutes');
select is((public.consumer_instagram_prove('MESITA-AAAAA2', 'ana.4858') ->> 'code'), 'expired', 'an expired code');
select pg_temp.code('MESITA-AAAAA3');
select is((public.consumer_instagram_prove('MESITA-AAAAA3', 'someone.else') ->> 'code'), 'wrong_account', 'the wrong account');
select is((select failed_reason from public.consumer_instagram_claims where code = 'MESITA-AAAAA3'), 'wrong_account', 'the app can say why');
select ok((pg_temp.ig()).instagram_proved_at is null, 'none of them verified the handle');

select is((public.consumer_instagram_prove('MESITA-AAAAA3', 'ana.4858') ->> 'code'), 'verified', 'the right account retries the same code');
select ok((pg_temp.ig()).instagram_proved_at is not null and (pg_temp.ig()).instagram_followers_count is null,
  'verified, and no follower count is kept (MESITA-5455)');
select is((public.consumer_instagram_prove('MESITA-AAAAA3', 'ana.4858') ->> 'code'), 'unknown', 'a code works once');

select is(public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000b4858', 'ana.4858', true), false,
  'a handle another guest verified is saved but never shared');
select throws_ok(
  $$ update public.consumer_instagram set instagram_handle_shown = true where consumer_id = '00000000-0000-4000-8000-0000000b4858' $$,
  'P0001', 'handle_proved_elsewhere', 'nor switched on later');

select pg_temp.code('MESITA-AAAAA9');
select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a4858', 'ana.new');
select ok((pg_temp.ig()).instagram_proved_at is null
  and (pg_temp.ig()).instagram_followers_count is null and (pg_temp.ig()).instagram_handle_shown is true,
  'a new handle clears the badge and is shared again (MESITA-6264)');
select is((select count(*)::int from public.consumer_instagram_claims where consumer_id = '00000000-0000-4000-8000-0000000a4858'), 0,
  'and the pending code');

-- MESITA-5233: the photo is a permission, per account.
select is(coalesce((select use_instagram_photo from public.consumer_instagram where consumer_id = '00000000-0000-4000-8000-0000000b4858'), false), false,
  'a new guest has not said yes to the Instagram photo');
update public.consumer_instagram set use_instagram_photo = true where consumer_id = '00000000-0000-4000-8000-0000000a4858';
select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a4858', 'ana.other');
select is((pg_temp.ig()).use_instagram_photo, false, 'a changed handle resets the yes');

select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000b4858', 'shared.5233');
update public.consumer_instagram set use_instagram_photo = true where consumer_id = '00000000-0000-4000-8000-0000000b4858';
update public.consumers
   set avatar_url = 'https://x.supabase.co/storage/v1/object/public/consumer-avatars/00000000-0000-4000-8000-0000000b4858/instagram-photo-1.jpg'
 where id = '00000000-0000-4000-8000-0000000b4858';
select public.consumer_instagram_set_handle('00000000-0000-4000-8000-0000000a4858', 'shared.5233');
-- MESITA-5750: nobody proved it, so two accounts hold the same handle (Genesis).
select is((select count(*)::int from public.consumer_instagram where instagram_handle = 'shared.5233'), 2,
  'two accounts can save the same unverified handle');
insert into public.consumer_instagram_claims (consumer_id, handle, code)
values ('00000000-0000-4000-8000-0000000a4858', 'shared.5233', 'MESITA-PHOTO1')
on conflict (consumer_id) do update set handle = excluded.handle, code = excluded.code,
  created_at = now(), failed_reason = null;
select is((public.consumer_instagram_prove('MESITA-PHOTO1', 'shared.5233') ->> 'code'), 'verified', 'Ana proves the handle Bea held');
select ok((select i.use_instagram_photo is false and c.avatar_url is null and i.instagram_handle is null
             from public.consumers c join public.consumer_instagram i on i.consumer_id = c.id
            where c.id = '00000000-0000-4000-8000-0000000b4858'),
  'Bea loses the handle, the yes and the Instagram-copied picture');

select ok(
  not has_function_privilege('authenticated', 'public.consumer_instagram_set_handle(uuid, text, boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.consumer_instagram_prove(text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.consumer_instagram_prove(text, text)', 'EXECUTE'),
  'client roles run neither');

select * from finish();
rollback;
