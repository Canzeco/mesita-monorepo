-- MESITA-7704 — the card pictures: no client reads or writes them, and one
-- caller at a time draws one.
begin;
create extension if not exists pgtap with schema public;
select plan(16);

select ok(not has_table_privilege('anon', 'public.reward_card_pictures', 'select'), 'anon cannot read the pictures table');
select ok(not has_table_privilege('authenticated', 'public.reward_card_pictures', 'select'), 'a signed-in client cannot either');
select ok(not has_function_privilege('authenticated', 'public.reward_card_picture_claim(text)', 'execute'), 'a client cannot claim a draw');
select ok(not has_function_privilege('authenticated', 'public.reward_card_picture_done(text, text, text)', 'execute'), 'a client cannot name the picture to show');
select is((select public from storage.buckets where id = 'reward-cards'), true, 'a picture is read by its public address');
select is(
  (select count(*)::integer from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and (coalesce(qual, '') like '%reward-cards%' or coalesce(with_check, '') like '%reward-cards%')),
  0, 'no policy opens the bucket, so nobody lists it or writes to it');

select ok(public.reward_card_picture_claim('a/1.png'), 'the first caller draws');
select ok(not public.reward_card_picture_claim('a/1.png'), 'the second one at the same moment does not');
update public.reward_card_pictures set claimed_at = now() - interval '3 minutes' where path = 'a/1.png';
select ok(public.reward_card_picture_claim('a/1.png'), 'a draw that never answered can be tried again after two minutes');
update public.reward_card_pictures set claimed_at = now() - interval '3 minutes' where path = 'a/1.png';
select ok(public.reward_card_picture_claim('a/1.png'), 'and a third time');
select public.reward_card_picture_done('a/1.png', null, 'photo 404');
update public.reward_card_pictures set claimed_at = now() - interval '3 hours' where path = 'a/1.png';
select ok(not public.reward_card_picture_claim('a/1.png'), 'after three tries a photo that fails is left alone');
select is((select last_error from public.reward_card_pictures where path = 'a/1.png'), 'photo 404', 'and the row says why');
update public.reward_card_pictures set claimed_at = now() - interval '25 hours' where path = 'a/1.png';
select ok(public.reward_card_picture_claim('a/1.png'), 'until the next day');

select public.reward_card_picture_done('a/1.png', 'brand/1.png', null);
select public.reward_card_picture_done('a/1.png', null, 'late');
select is((select stored_path from public.reward_card_pictures where path = 'a/1.png'), 'brand/1.png', 'a late failure never unsets a stored picture');
update public.reward_card_pictures set claimed_at = now() - interval '9 days' where path = 'a/1.png';
select ok(not public.reward_card_picture_claim('a/1.png'), 'a stored picture is never drawn again');
select ok(public.reward_card_picture_claim('a/2.png'), 'another picture is its own claim');

select * from finish();
rollback;
