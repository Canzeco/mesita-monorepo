-- MESITA-6461 — premier_subscriptions (pricing step 2, part 1): one active
-- row per place (pending_checkout, unknown, active, past_due) by a partial
-- unique index; pending_scheduled has its own one-per-place index and is not
-- active; scheduled is in neither; premier_active(place_id) is true only for
-- the four active statuses. EF-only: RLS on, no policy, client roles hold
-- nothing on the table or the function.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000646100', 'mesita-646100-probe', 'active', 'ready', 'USD', 'Subs One Active'),
  ('00000000-0000-4000-8000-000000646101', 'mesita-646101-probe', 'active', 'ready', 'USD', 'Subs Scheduled'),
  ('00000000-0000-4000-8000-000000646102', 'mesita-646102-probe', 'active', 'ready', 'USD', 'Subs Statuses');

-- ━━━ EF-only ━━━
select ok(
  (select relrowsecurity from pg_class where oid = 'public.premier_subscriptions'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'premier_subscriptions')
    and not has_table_privilege('anon', 'public.premier_subscriptions', 'SELECT')
    and not has_table_privilege('authenticated', 'public.premier_subscriptions', 'SELECT')
    and not has_table_privilege('authenticated', 'public.premier_subscriptions', 'INSERT')
    and not has_table_privilege('authenticated', 'public.premier_subscriptions', 'UPDATE'),
  'premier_subscriptions is EF-only'
);
select ok(
  not has_function_privilege('anon', 'public.premier_active(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_active(uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.premier_active(uuid)', 'EXECUTE'),
  'premier_active is service-role only'
);
select has_index('public', 'premier_subscriptions', 'premier_subscriptions_status_period_end_idx',
  array['status', 'current_period_end'], 'the cron reads by (status, current_period_end)');
-- MESITA-6462: each row names its Stripe mode, so reset counts a live row.
select col_not_null('public', 'premier_subscriptions', 'livemode',
  'livemode is not null: every row names the Stripe mode of its ids');

-- ━━━ One active row per place ━━━
select is(public.premier_active('00000000-0000-4000-8000-000000646100'), false,
  'a place with no row is not Premier');

insert into public.premier_subscriptions (place_id, tier, status)
values ('00000000-0000-4000-8000-000000646100', 1, 'active');

select is(public.premier_active('00000000-0000-4000-8000-000000646100'), true,
  'an active row makes the place Premier');

select throws_ok(
  $$insert into public.premier_subscriptions (place_id, tier, status)
    values ('00000000-0000-4000-8000-000000646100', 2, 'pending_checkout')$$,
  '23505', null,
  'a second active row for the same place is refused by the index'
);
select throws_ok(
  $$insert into public.premier_subscriptions (place_id, tier, status)
    values ('00000000-0000-4000-8000-000000646100', 2, 'unknown')$$,
  '23505', null,
  'an unknown row counts as active: refused beside an active one'
);

-- A row that ends frees the place for the next.
update public.premier_subscriptions set status = 'canceled'
 where place_id = '00000000-0000-4000-8000-000000646100';
select lives_ok(
  $$insert into public.premier_subscriptions (place_id, tier, status)
    values ('00000000-0000-4000-8000-000000646100', 2, 'past_due')$$,
  'once the active row is canceled, a new active row is allowed'
);

-- ━━━ pending_scheduled and scheduled are not active ━━━
insert into public.premier_subscriptions (place_id, tier, status)
values ('00000000-0000-4000-8000-000000646101', 2, 'pending_scheduled');
select is(public.premier_active('00000000-0000-4000-8000-000000646101'), false,
  'a pending_scheduled row is not active');

select throws_ok(
  $$insert into public.premier_subscriptions (place_id, tier, status)
    values ('00000000-0000-4000-8000-000000646101', 1, 'pending_scheduled')$$,
  '23505', null,
  'one pending_scheduled row per place'
);

select lives_ok(
  $$insert into public.premier_subscriptions (place_id, tier, status)
    values ('00000000-0000-4000-8000-000000646101', 1, 'active'),
           ('00000000-0000-4000-8000-000000646101', 2, 'scheduled'),
           ('00000000-0000-4000-8000-000000646101', 2, 'scheduled')$$,
  'pending_scheduled and scheduled rows sit beside an active row; scheduled has no index'
);

-- ━━━ premier_active per status ━━━
-- One row at a time on its own place: true for the four active statuses,
-- false for the other four.
create function pg_temp.premier_active_with(p_status text) returns boolean
language plpgsql as $$
declare v boolean;
begin
  delete from public.premier_subscriptions where place_id = '00000000-0000-4000-8000-000000646102';
  insert into public.premier_subscriptions (place_id, tier, status)
  values ('00000000-0000-4000-8000-000000646102', 1, p_status);
  v := public.premier_active('00000000-0000-4000-8000-000000646102');
  return v;
end $$;

select is(pg_temp.premier_active_with('pending_checkout'), true, 'premier_active: pending_checkout is on');
select is(pg_temp.premier_active_with('unknown'), true, 'premier_active: unknown is on');
select is(pg_temp.premier_active_with('active'), true, 'premier_active: active is on');
select is(pg_temp.premier_active_with('past_due'), true, 'premier_active: past_due is on');
select is(pg_temp.premier_active_with('pending_scheduled'), false, 'premier_active: pending_scheduled is off');
select is(pg_temp.premier_active_with('scheduled'), false, 'premier_active: scheduled is off');
select is(pg_temp.premier_active_with('canceled'), false, 'premier_active: canceled is off');
select is(pg_temp.premier_active_with('refunded_duplicate'), false, 'premier_active: refunded_duplicate is off');

select throws_ok(
  $$insert into public.premier_subscriptions (place_id, tier, status)
    values ('00000000-0000-4000-8000-000000646102', 3, 'active')$$,
  '23514', null,
  'tier is 1 (Pro) or 2 (Max)'
);

select * from finish();
rollback;
