-- MESITA-5803 — the database tells a guest's topic when their balance at a
-- place or a voucher purchase changed, only with the flag `realtime` on, as
-- a nudge with no amount.
--
-- realtime.send writes the event as a row of realtime.messages in the
-- writer's transaction (Realtime broadcasts it from the WAL after commit), so
-- this file reads those rows back: topic user:<guest>, event "change",
-- payload exactly { kind, id }.

begin;

create extension if not exists pgtap with schema public;

select plan(14);

-- realtime.messages is partitioned by day and Realtime makes the partitions;
-- realtime.send stamps now(). A partition for today, if Realtime has not made
-- one here yet (rolled back with the test).
do $$
declare
  d date := (now() at time zone 'utc')::date;
begin
  if not exists (
    select 1 from pg_inherits i join pg_class c on c.oid = i.inhrelid
     where i.inhparent = 'realtime.messages'::regclass
       and c.relname = 'messages_' || to_char(d, 'YYYY_MM_DD')
  ) then
    execute format(
      'create table realtime.%I partition of realtime.messages for values from (%L) to (%L)',
      'messages_' || to_char(d, 'YYYY_MM_DD'), d::timestamp, (d + 1)::timestamp);
  end if;
exception when others then
  raise notice 'probe partition not made: %', sqlerrm;
end
$$;

select has_function('realtime', 'send', array['jsonb', 'text', 'text', 'boolean'],
  'realtime.send exists: the database can publish');

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5803'),
  ('00000000-0000-4000-8000-0000000b5803');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a5803'),
  ('00000000-0000-4000-8000-0000000b5803');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015803', 'mesita-5803-live-probe', 'active', 'generating', 'MXN', 'Live Probe');

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values
  ('00000000-0000-4000-8000-0000000d5803', '00000000-0000-4000-8000-0000000a5803',
   '00000000-0000-4000-8000-000000015803', 20000, 'mxn', 'open', 'acct_test_5803',
   'voucher_200', 2000, 1000, 'cs_test_5803_d'),
  ('00000000-0000-4000-8000-0000000e5803', '00000000-0000-4000-8000-0000000a5803',
   '00000000-0000-4000-8000-000000015803', 20000, 'mxn', 'open', 'acct_test_5803',
   'voucher_200', 2000, 1000, 'cs_test_5803_e'),
  ('00000000-0000-4000-8000-0000000f5803', '00000000-0000-4000-8000-0000000a5803',
   '00000000-0000-4000-8000-000000015803', 20000, 'mxn', 'open', 'acct_test_5803',
   'voucher_200', 2000, 1000, 'cs_test_5803_f');

-- The events on a guest's topic, oldest first, as `kind:id`.
create function pg_temp.heard(p_guest text) returns text[] language sql as $$
  select coalesce(array_agg((m.payload ->> 'kind') || ':' || (m.payload ->> 'id') order by m.inserted_at, m.id), '{}')
    from realtime.messages m
   where m.topic = 'user:' || p_guest
     and m.event = 'change'
     and m.extension = 'broadcast'
     and m.private;
$$;

-- At least one event, and every one is "your balance at the probe place".
-- A `notification` nudge (MESITA-5794: any consumer_notifications row) is
-- the badge's, not the balance's, and is pinned in
-- realtime_notification_badge.test.sql.
create function pg_temp.only_balance_here(p_guest text) returns boolean language sql as $$
  with money as (
    select coalesce(array_agg(e), '{}') as events
      from unnest(pg_temp.heard(p_guest)) e
     where e not like 'notification:%'
  )
  select cardinality(money.events) > 0
     and money.events <@ array['balance:00000000-0000-4000-8000-000000015803']
    from money;
$$;

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config
     set feature_flags = case when p_on then feature_flags || '{"realtime": true}'::jsonb
                              else feature_flags - 'realtime' end
   where id = 1;
$$;

-- ━━━ Flag off: nothing is published ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.flag(false); end $$;
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d5803', 'pi_test_5803_d',
                                 now() - interval '1 minute', now() - interval '1 minute');
end $$;

select ok(
  exists (select 1 from public.wallet_entries where purchase_id = '00000000-0000-4000-8000-0000000d5803'),
  'flag off: the purchase is credited as before'
);
select is(pg_temp.heard('00000000-0000-4000-8000-0000000a5803'), '{}'::text[],
  'flag off: nothing reaches the guest''s topic');

-- ━━━ Flag on: a credited voucher ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.flag(true); end $$;
select ok(internal.realtime_flag_on(), 'the database reads the flag on');

do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000e5803', 'pi_test_5803_e',
                                 now() - interval '1 minute', now() - interval '1 minute');
end $$;

select ok(
  pg_temp.heard('00000000-0000-4000-8000-0000000a5803')
    @> array['balance:00000000-0000-4000-8000-000000015803',
             'purchase:00000000-0000-4000-8000-0000000e5803'],
  'a credited voucher tells the guest: their balance at the place, and the purchase'
);

select is(
  (select array_agg(distinct k order by k)
     from realtime.messages m, jsonb_object_keys(m.payload) k
    where m.topic = 'user:00000000-0000-4000-8000-0000000a5803'),
  array['id', 'kind'],
  'every event is { kind, id } and nothing else: no amount, no status'
);

select is(pg_temp.heard('00000000-0000-4000-8000-0000000b5803'), '{}'::text[],
  'another guest hears nothing of it');

-- ━━━ Under review: the purchase is announced, the read decides ━━━━━━━━━━━━━━

update public.wallet_purchases
   set status = 'needs_review', paid_at = now()
 where id = '00000000-0000-4000-8000-0000000f5803';

select ok(
  'purchase:00000000-0000-4000-8000-0000000f5803' = any(pg_temp.heard('00000000-0000-4000-8000-0000000a5803')),
  'a purchase put under review announces `purchase` (the screen reads it, still processing)'
);

select ok(
  not exists (select 1 from public.wallet_entries where purchase_id = '00000000-0000-4000-8000-0000000f5803'),
  'and no money moved for it: no entry, no balance'
);

-- ━━━ A gift: both guests' balances ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

delete from realtime.messages
 where topic in ('user:00000000-0000-4000-8000-0000000a5803', 'user:00000000-0000-4000-8000-0000000b5803');

-- Out of the gift dispute window (MESITA-6195): a fresh purchase cannot be gifted.
update public.wallet_purchases set paid_at = now() - interval '200 days'
 where consumer_id = '00000000-0000-4000-8000-0000000a5803' and status = 'paid';
do $$ begin
  perform wallet_send_credit('00000000-0000-4000-8000-0000000a5803', '00000000-0000-4000-8000-000000015803', 5000, 'MXN', false,
                             '00000000-0000-4000-8000-00000000a803', repeat('c', 64));
end $$;
select ok(pg_temp.only_balance_here('00000000-0000-4000-8000-0000000a5803'),
  'sending credit tells the sender their balance there changed');

do $$ begin
  perform wallet_claim_gift(repeat('c', 64), '00000000-0000-4000-8000-0000000b5803', false);
end $$;
select ok(pg_temp.only_balance_here('00000000-0000-4000-8000-0000000b5803'),
  'a gift received tells the friend their balance there changed');

-- ━━━ Pending turned Available: the cron's credit_ready row ━━━━━━━━━━━━━━━━━━━

delete from realtime.messages where topic = 'user:00000000-0000-4000-8000-0000000b5803';
insert into public.consumer_notifications (consumer_id, kind, payload)
values ('00000000-0000-4000-8000-0000000b5803', 'credit_ready',
        jsonb_build_object('key', 'probe-5803', 'place_id', '00000000-0000-4000-8000-000000015803',
                           'amount_cents', 2000, 'currency', 'mxn'));
select ok(pg_temp.only_balance_here('00000000-0000-4000-8000-0000000b5803'),
  'credit turning Available (no entry written) tells the guest their balance there changed');

-- ━━━ Clients cannot publish through it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('authenticated', 'internal.realtime_tell_guest(uuid, text, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'internal.realtime_tell_guest(uuid, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'internal.realtime_flag_on()', 'EXECUTE')
    and not has_schema_privilege('authenticated', 'internal', 'USAGE')
    and not has_schema_privilege('anon', 'internal', 'USAGE'),
  'client roles cannot run the publisher or the flag read, nor reach schema internal'
);

-- MESITA-5891: the helpers live off the public RPC surface.
select ok(
  to_regprocedure('public.realtime_tell_guest(uuid, text, uuid)') is null
    and to_regprocedure('public.realtime_flag_on()') is null
    and to_regprocedure('public.ticket_stored_final(text, text)') is null,
  'realtime_tell_guest, realtime_flag_on and ticket_stored_final are not in schema public'
);

select * from finish();
rollback;
