-- MESITA-5960 — the Story Reward's credit, to the cent (built dark behind the
-- flag story_reward). pay_bill_story_reward is the waiter's "Posted a Story"
-- tick on a closed bill:
--   · flag off: refused not_available, nothing written;
--   · on: the place's amount as one `story` credit, landing 3 hours after the
--     bill closed (Pending until then), drawn on the place's credit line;
--   · once per bill (a replay answers the first), once per guest per place
--     per day (the place's day), never past 3 hours, never with the setting
--     Off or Mesita's vouchers off, never outside MXN, never beyond the
--     place's credit lines, never for another place's bill;
--   · only from the phone that sent the bill (p_key_hash = staff_key_hash),
--     never a token the guest minted on another phone, and only on a bill a
--     waiter's code handled.
-- Two ticks at once are in story_reward_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(33);

-- The place, in Mexico City's day, with one approved MX$150 line.
insert into public.places (id, slug, status, content_status, currency, name, timezone) values
  ('00000000-0000-4000-8000-000000005960', 'mesita-5960-story', 'active', 'generating', 'MXN', 'Story Probe', 'America/Mexico_City'),
  ('00000000-0000-4000-8000-000000015960', 'mesita-5960-noline', 'active', 'generating', 'MXN', 'No Line Probe', 'America/Mexico_City');
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values ('00000000-0000-4000-8000-000000005960', false, gen_random_uuid(), 100000, 'MXN', 18, current_date,
        'ecb', 15000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now() - interval '2 days', now() - interval '2 days');
-- Every place has its settings row from birth; insert it where a test stack has none.
insert into public.place_settings (place_id) values
  ('00000000-0000-4000-8000-000000005960'), ('00000000-0000-4000-8000-000000015960')
on conflict (place_id) do nothing;
update public.place_settings set post_reward_cents = 5000
 where place_id in ('00000000-0000-4000-8000-000000005960', '00000000-0000-4000-8000-000000015960');

-- One waiter's code at each place.
insert into public.place_waiter_codes (id, place_id, name, code_hash) values
  ('00000000-0000-4000-8000-0000000c5960', '00000000-0000-4000-8000-000000005960', 'Beto', repeat('c', 64)),
  ('00000000-0000-4000-8000-0000001c5960', '00000000-0000-4000-8000-000000015960', 'Ana', repeat('c', 64));

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5960')::uuid; $$;
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 2) g;
insert into public.consumers (id, first_name) select pg_temp.guest(g), 'Guest' from generate_series(1, 2) g
on conflict do nothing;

-- A bill of guest p_n at the place, in the status given, paid at p_paid.
create function pg_temp.bill(p_n integer, p_status text, p_paid timestamptz,
                             p_place uuid default '00000000-0000-4000-8000-000000005960',
                             p_currency text default 'mxn', p_coded boolean default true) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, bill_cents, quote,
                                staff_key_hash, waiter_code_id, expires_at, deadline_at, tender, cash_cents, paid_at, created_at)
  values (v, pg_temp.guest(p_n), p_place, false, p_currency, p_status,
          case when p_status = 'paid' then 30000 end,
          case when p_status = 'paid' then '{}'::jsonb end,
          repeat('d', 64),
          case when p_coded then (select c.id from public.place_waiter_codes c where c.place_id = p_place) end,
          coalesce(p_paid, now()) + interval '10 minutes', coalesce(p_paid, now()) + interval '10 minutes',
          case when p_status = 'paid' then 'cash' end,
          case when p_status = 'paid' then 30000 end,
          p_paid, coalesce(p_paid, now()) - interval '5 minutes');
  return v;
end $$;
-- The tick, from the phone that sent the bill unless p_phone says otherwise.
create function pg_temp.tick(p_bill uuid, p_now timestamptz default now(),
                             p_place uuid default '00000000-0000-4000-8000-000000005960',
                             p_phone text default repeat('d', 64)) returns jsonb language sql as $$
  select public.pay_bill_story_reward(p_bill, p_place, p_phone, p_now); $$;
create function pg_temp.code(p jsonb) returns text language sql as $$
  select coalesce(p->>'outcome', p->>'code'); $$;
-- count|sum of the guest's story credits at the place.
create function pg_temp.stories(p_n integer) returns text language sql as $$
  select concat_ws('|', count(*), coalesce(sum(amount_cents), 0)) from public.wallet_entries
   where consumer_id = pg_temp.guest(p_n) and kind = 'story'; $$;
create function pg_temp.balance(p_n integer) returns text language sql as $$
  select concat_ws('|', available_cents, pending_cents, held_cents, spendable_cents)
    from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000005960', 'mxn', false); $$;
create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config
     set feature_flags = coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('story_reward', p_on)
   where id = 1; $$;

create temp table s (k text primary key, id uuid);
insert into s values
  ('paid', pg_temp.bill(1, 'paid', now() - interval '10 minutes')),
  ('open', pg_temp.bill(1, 'open', null)),
  ('again', pg_temp.bill(1, 'paid', now() - interval '5 minutes')),
  ('old', pg_temp.bill(2, 'paid', now() - interval '3 days')),
  ('late', pg_temp.bill(2, 'paid', now() - interval '4 hours')),
  ('usd', pg_temp.bill(2, 'paid', now() - interval '2 days', p_currency => 'usd')),
  ('noline', pg_temp.bill(2, 'paid', now() - interval '10 minutes', '00000000-0000-4000-8000-000000015960')),
  ('nocode', pg_temp.bill(2, 'paid', now() - interval '10 minutes', p_coded => false));

-- ── Flag off: nothing pays ──
select pg_temp.flag(false);
select ok(not internal.story_reward_on(), 'the flag reads off');
select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'paid'), 'not_available', 'flag off: the tick is refused');
select is(pg_temp.stories(1), '0|0', 'and nothing is written');

-- ── Flag on ──
select pg_temp.flag(true);
select ok(internal.story_reward_on(), 'the flag reads on');
select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'open'), 'not_paid', 'an open bill earns nothing yet');
select is((select pg_temp.code(pg_temp.tick(id, p_place => '00000000-0000-4000-8000-000000015960')) from s where k = 'paid'),
  'gone', 'another place''s scan token cannot tick this bill');

select is((select pg_temp.code(pg_temp.tick(id, p_phone => repeat('e', 64))) from s where k = 'paid'),
  'not_this_phone', 'a token minted on another phone (the guest''s own sign-in) cannot tick the bill');
select is((select pg_temp.code(pg_temp.tick(id, p_phone => null)) from s where k = 'paid'),
  'not_this_phone', 'nor a tick that names no phone');
select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'nocode'), 'code_needed',
  'a bill no waiter''s code handled earns nothing');

select is((select pg_temp.tick(id) - 'available_at' from s where k = 'paid'),
  '{"ok": true, "outcome": "rewarded", "amount_cents": 5000}'::jsonb, 'a paid bill earns the place''s MX$50');
select is((select (pg_temp.tick(s.id)->>'available_at')::timestamptz = paid_at + interval '3 hours'
             from s join public.pay_bills b on b.id = s.id where k = 'paid'),
  true, 'landing 3 hours after the bill closed');
select is(pg_temp.stories(1), '1|5000', 'one story credit of MX$50');
select is(pg_temp.balance(1), '0|5000|0|0', 'Pending until it lands: not spendable yet');
select is((select e.bill_id from public.wallet_entries e where e.consumer_id = pg_temp.guest(1) and e.kind = 'story'),
  (select id from s where k = 'paid'), 'the credit names the bill it was earned on');
select is(public.wallet_place_outstanding('00000000-0000-4000-8000-000000005960', 'mxn', false), 5000,
  'the place owes it: outstanding up MX$50');
select is((select sum(k.amount_cents)::integer from public.wallet_entry_lines k
             join public.wallet_entries e on e.id = k.entry_id
            where e.consumer_id = pg_temp.guest(1) and e.kind = 'story' and k.line_id is not null),
  5000, 'drawn on the place''s credit line');

select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'paid'), 'already', 'a second tick on the bill is the first');
select is((select (pg_temp.tick(id)->>'amount_cents')::integer from s where k = 'paid'), 5000, 'with the same amount');
select is(pg_temp.stories(1), '1|5000', 'and writes nothing more');

select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'again'), 'already_today',
  'another bill the same day: one Story Reward per guest per place per day');
select is(pg_temp.stories(1), '1|5000', 'still one');

select is((select pg_temp.code(pg_temp.tick(s.id, b.paid_at + interval '1 minute')) from s join public.pay_bills b on b.id = s.id where k = 'old'),
  'rewarded', 'another day earns again (ticked within its 3 hours)');
select is((select available_at = b.paid_at + interval '3 hours' from public.pay_bill_stories x join public.pay_bills b on b.id = x.bill_id
            where x.bill_id = (select id from s where k = 'old')),
  true, 'and lands 3 hours after its own bill closed');
select is((select day from public.pay_bill_stories where bill_id = (select id from s where k = 'old')),
  (select (paid_at at time zone 'America/Mexico_City')::date from public.pay_bills where id = (select id from s where k = 'old')),
  'the day is the place''s calendar day');

select is((select pg_temp.code(pg_temp.tick(s.id)) from s where k = 'late'), 'too_late', 'never 3 hours after the bill closed');
select is((select pg_temp.code(pg_temp.tick(s.id, b.paid_at + interval '1 minute')) from s join public.pay_bills b on b.id = s.id where k = 'usd'),
  'currency_unsupported', 'MXN only');
select is((select pg_temp.code(pg_temp.tick(id, p_place => '00000000-0000-4000-8000-000000015960')) from s where k = 'noline'),
  'no_room', 'a place whose credit lines cannot hold it gives nothing');

-- ── The place's setting and Mesita's switch ──
update public.place_settings set post_reward_cents = null where place_id = '00000000-0000-4000-8000-000000005960';
insert into s values ('off', pg_temp.bill(2, 'paid', now() - interval '10 minutes'));
select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'off'), 'reward_off', 'Off: nothing');
update public.place_settings set post_reward_cents = 10000, admin_vouchers_off = true where place_id = '00000000-0000-4000-8000-000000005960';
select is((select pg_temp.code(pg_temp.tick(id)) from s where k = 'off'), 'reward_off', 'Mesita''s vouchers off: nothing');
select is(pg_temp.stories(2), '1|5000', 'the second guest holds only the other day''s credit');

-- ── The schema ──
select throws_ok(
  $q$insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode)
     values ('00000000-0000-4000-8000-000000015960'::uuid, '00000000-0000-4000-8000-000000005960', 'story', 100, 'mxn', false)$q$,
  '23514', null, 'a story credit always names its bill');
select throws_ok(
  $q$update public.place_settings set post_reward_cents = 3000 where place_id = '00000000-0000-4000-8000-000000005960'$q$,
  '23514', null, 'the setting is Off, MX$20, MX$50 or MX$100 only');
select ok(not has_function_privilege('authenticated', 'public.pay_bill_story_reward(uuid, uuid, text, timestamptz)', 'execute')
          and not has_function_privilege('anon', 'public.pay_bill_story_reward(uuid, uuid, text, timestamptz)', 'execute'),
  'only the service role ticks');

select * from finish();
rollback;
