-- MESITA-6472 — a failed Premier renewal is told once (pricing step 10):
-- premier_subscription_notice writes the payer's Me › Notifications row and,
-- when the place's live owner is not the payer, one premier_owner_emails
-- row; the same key again writes nothing. past_due keeps the level; the end
-- drops it. Money rule (MVP).

begin;

create extension if not exists pgtap with schema public;

select plan(14);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000006472a1'),
  ('00000000-0000-4000-8000-0000006472a2');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000006472a1', 'Payer'),
  ('00000000-0000-4000-8000-0000006472a2', 'Owner');

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000647200', 'mesita-647200-probe', 'active', 'ready', 'USD', 'Failed Renewal'),
  ('00000000-0000-4000-8000-000000647201', 'mesita-647201-probe', 'active', 'ready', 'USD', 'Owner Pays');

insert into public.place_members (place_id, consumer_id, method, role, verified_at, expires_at, revoked_at) values
  ('00000000-0000-4000-8000-000000647200', '00000000-0000-4000-8000-0000006472a2', 'phone_code', 'owner', now(), 'infinity', null),
  ('00000000-0000-4000-8000-000000647201', '00000000-0000-4000-8000-0000006472a1', 'phone_code', 'owner', now(), 'infinity', null);

insert into public.premier_subscriptions (id, place_id, payer_id, tier, status, stripe_subscription_id, current_period_end) values
  ('00000000-0000-4000-8000-0000006472b0', '00000000-0000-4000-8000-000000647200', '00000000-0000-4000-8000-0000006472a1', 1, 'active', 'sub_6472_a', now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000006472b1', '00000000-0000-4000-8000-000000647201', '00000000-0000-4000-8000-0000006472a1', 2, 'active', 'sub_6472_b', now() + interval '1 day');
select public.place_premier_recompute('00000000-0000-4000-8000-000000647200');

-- ━━━ past_due keeps the level ━━━
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006472b0', '{"subscription_id":"sub_6472_a","status":"past_due","tier":1}'::jsonb);
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000647200'), 1::smallint,
  'past_due keeps the place''s level');

-- ━━━ The failed renewal, told once ━━━
select is(
  public.premier_subscription_notice('00000000-0000-4000-8000-0000006472b0', 'premier_renewal_failed', 'in_6472_1') ->> 'payer_new',
  'true', 'the first notice writes the payer''s row');
select is(
  public.premier_subscription_notice('00000000-0000-4000-8000-0000006472b0', 'premier_renewal_failed', 'in_6472_1') ->> 'payer_new',
  'false', 'the same key again writes nothing');
select is(
  (select count(*)::int from public.consumer_notifications where consumer_id = '00000000-0000-4000-8000-0000006472a1' and kind = 'premier_renewal_failed'),
  1, 'one premier_renewal_failed row for the payer');
select is(
  (select payload ->> 'place_name' from public.consumer_notifications where consumer_id = '00000000-0000-4000-8000-0000006472a1' and kind = 'premier_renewal_failed'),
  'Failed Renewal', 'the row names the place');
select is(
  (select count(*)::int from public.premier_owner_emails where subscription_id = '00000000-0000-4000-8000-0000006472b0' and owner_id = '00000000-0000-4000-8000-0000006472a2'),
  1, 'one owner email row for an owner who is not the payer');

-- ━━━ The end: the level drops, told once ━━━
select public.premier_subscription_sync('00000000-0000-4000-8000-0000006472b0', '{"subscription_id":"sub_6472_a","status":"canceled"}'::jsonb);
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000647200'), 0::smallint,
  'canceled drops the place to Standard');
select public.premier_subscription_notice('00000000-0000-4000-8000-0000006472b0', 'premier_ended', 'end');
select public.premier_subscription_notice('00000000-0000-4000-8000-0000006472b0', 'premier_ended', 'end');
select is(
  (select count(*)::int from public.consumer_notifications where consumer_id = '00000000-0000-4000-8000-0000006472a1' and kind = 'premier_ended'),
  1, 'one premier_ended row for the payer');
select is(
  (select array_agg(kind order by kind) from public.premier_owner_emails where subscription_id = '00000000-0000-4000-8000-0000006472b0'),
  array['premier_ended', 'premier_renewal_failed'], 'one owner email row per notice');

-- ━━━ An owner who pays gets no outbox row ━━━
select is(
  public.premier_subscription_notice('00000000-0000-4000-8000-0000006472b1', 'premier_renewal_failed', 'in_6472_2') ->> 'owner_id',
  null, 'the payer is the owner: no owner');
select is((select count(*)::int from public.premier_owner_emails where subscription_id = '00000000-0000-4000-8000-0000006472b1'), 0,
  'and no owner email row');

-- ━━━ Refusals ━━━
select is(
  public.premier_subscription_notice('00000000-0000-4000-8000-0000006472b0', 'bill_paid', 'x') ->> 'code',
  'bad_kind', 'another kind is refused');
select is(
  public.premier_subscription_notice('00000000-0000-4000-8000-0000006472ff', 'premier_ended', 'end') ->> 'code',
  'unknown_row', 'an unknown row writes nothing');

-- ━━━ Service role only ━━━
select ok(
  not has_function_privilege('authenticated', 'public.premier_subscription_notice(uuid, text, text)', 'execute'),
  'clients cannot call the writer');

select * from finish();
rollback;
