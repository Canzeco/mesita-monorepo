-- MESITA-6471 — the seven-day Premier renewal reminder's writer
-- (premier_renewal_remind): one reminder row per subscription and period end,
-- written before the notification, so a second run writes nothing; nothing
-- for a row that does not renew. Money rule (MVP tests): never twice.
-- MESITA-6482: an owner's scheduled take-over is reminded of its first
-- charge, once.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-000000647100');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-000000647100', 'Payer') on conflict do nothing;

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000647101', 'mesita-647101-probe', 'active', 'ready', 'USD', 'Renewal Probe'),
  ('00000000-0000-4000-8000-000000647102', 'mesita-647102-probe', 'active', 'ready', 'USD', 'Renewal Off Probe');

insert into public.premier_subscriptions (id, place_id, payer_id, tier, status, stripe_subscription_id, current_period_end, cancel_at_period_end) values
  ('00000000-0000-4000-8000-0000006471a0', '00000000-0000-4000-8000-000000647101', '00000000-0000-4000-8000-000000647100', 1, 'active', 'sub_probe_6471a', '2027-06-01T12:00:00Z', false),
  ('00000000-0000-4000-8000-0000006471a1', '00000000-0000-4000-8000-000000647102', '00000000-0000-4000-8000-000000647100', 2, 'active', 'sub_probe_6471b', '2027-06-01T12:00:00Z', true),
  ('00000000-0000-4000-8000-0000006471a2', '00000000-0000-4000-8000-000000647102', '00000000-0000-4000-8000-000000647100', 2, 'scheduled', 'sub_probe_6471c', '2027-06-01T12:00:00Z', false);

-- ━━━ The first run writes the reminder and the notification ━━━
select isnt(
  public.premier_renewal_remind('00000000-0000-4000-8000-0000006471a0', '2027-06-01T12:00:00Z',
    '00000000-0000-4000-8000-000000647100', 'payer', 2900, 'usd'),
  null::uuid, 'the first run answers the notification''s id');
select is(
  (select count(*)::int from public.premier_renewal_reminders where subscription_id = '00000000-0000-4000-8000-0000006471a0'),
  1, 'one reminder row for the period end');
select is(
  (select payload ->> 'amount_cents' || ' ' || (payload ->> 'currency') || ' ' || (payload ->> 'tier') || ' ' || (payload ->> 'role')
     from public.consumer_notifications
    where consumer_id = '00000000-0000-4000-8000-000000647100' and kind = 'premier_renewal'),
  '2900 USD 1 payer', 'the notification names the price, the tier and who is told');
select is(
  (select r.notification_id = n.id from public.premier_renewal_reminders r
     join public.consumer_notifications n on n.kind = 'premier_renewal' and n.payload ->> 'key' = r.subscription_id::text
    where r.subscription_id = '00000000-0000-4000-8000-0000006471a0'),
  true, 'the reminder row points at its notification');

-- ━━━ A second run writes nothing ━━━
select is(
  public.premier_renewal_remind('00000000-0000-4000-8000-0000006471a0', '2027-06-01T12:00:00Z',
    '00000000-0000-4000-8000-000000647100', 'payer', 2900, 'usd'),
  null::uuid, 'the second run answers null: nothing to push');
select is(
  (select count(*)::int from public.consumer_notifications
    where consumer_id = '00000000-0000-4000-8000-000000647100' and kind = 'premier_renewal'),
  1, 'still one notification after the second run');

-- ━━━ Nothing for a row that does not renew, or another period ━━━
select is(
  public.premier_renewal_remind('00000000-0000-4000-8000-0000006471a1', '2027-06-01T12:00:00Z',
    '00000000-0000-4000-8000-000000647100', 'payer', 4900, 'usd'),
  null::uuid, 'renewal off: no reminder');
select is(
  public.premier_renewal_remind('00000000-0000-4000-8000-0000006471a0', '2027-06-02T12:00:00Z',
    '00000000-0000-4000-8000-000000647100', 'payer', 2900, 'usd'),
  null::uuid, 'a period end the row does not hold: no reminder');

-- ━━━ MESITA-6482: a scheduled take-over's first charge, once ━━━
select isnt(
  public.premier_renewal_remind('00000000-0000-4000-8000-0000006471a2', '2027-06-01T12:00:00Z',
    '00000000-0000-4000-8000-000000647100', 'payer', 4900, 'usd'),
  null::uuid, 'a scheduled take-over is reminded of its first charge');
select is(
  public.premier_renewal_remind('00000000-0000-4000-8000-0000006471a2', '2027-06-01T12:00:00Z',
    '00000000-0000-4000-8000-000000647100', 'payer', 4900, 'usd'),
  null::uuid, 'never twice for the scheduled take-over');
select is(
  (select count(*)::int from public.premier_renewal_reminders where subscription_id = '00000000-0000-4000-8000-0000006471a2'),
  1, 'one reminder row for the scheduled take-over');

-- ━━━ Grants ━━━
select ok(
  not has_function_privilege('authenticated', 'public.premier_renewal_remind(uuid, timestamp with time zone, uuid, text, integer, text)', 'EXECUTE'),
  'authenticated cannot write a reminder');
select ok(
  not has_table_privilege('authenticated', 'public.premier_renewal_reminders', 'SELECT'),
  'authenticated cannot read the reminders');

select * from finish();
rollback;
