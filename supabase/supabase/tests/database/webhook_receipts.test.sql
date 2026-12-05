-- MESITA-5565 — webhook receipts: EF-only, and a flood of refused requests
-- adds to a count, never rows. Old rows are dropped when a new hour row is
-- created, not on every request (MESITA-5620).

begin;

create extension if not exists pgtap with schema public;

select plan(5);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.webhook_receipts'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'webhook_receipts')
    and not has_table_privilege('anon', 'public.webhook_receipts', 'SELECT')
    and not has_table_privilege('authenticated', 'public.webhook_receipts', 'INSERT')
    and not has_function_privilege('anon', 'public.webhook_receipt_record(text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.webhook_receipt_record(text, text)', 'EXECUTE'),
  'webhook_receipts has RLS on, no policy, and client roles can neither read it nor record into it'
);

select public.webhook_receipt_record('webhook-elevenlabs-post-call', 'bad_signature');
select public.webhook_receipt_record('webhook-elevenlabs-post-call', 'bad_signature');
select public.webhook_receipt_record('webhook-elevenlabs-post-call', 'bad_signature');
select public.webhook_receipt_record('webhook-elevenlabs-post-call', 'accepted');

select is(
  (select array_agg(outcome || ':' || count order by outcome) from public.webhook_receipts
    where webhook = 'webhook-elevenlabs-post-call'),
  array['accepted:1', 'bad_signature:3'],
  'three refused requests in one hour are one row counting three'
);

insert into public.webhook_receipts (webhook, outcome, hour, last_at)
values ('webhook-elevenlabs-post-call', 'stale_event', now() - interval '40 days', now() - interval '40 days'),
       ('some-other-webhook', 'accepted', now() - interval '40 days', now() - interval '40 days');

-- MESITA-5620: a request that only adds to an hour's count deletes nothing.
select public.webhook_receipt_record('webhook-elevenlabs-post-call', 'accepted');
select is(
  (select count(*)::int from public.webhook_receipts
    where webhook = 'webhook-elevenlabs-post-call' and outcome = 'stale_event'),
  1,
  'a request counted on an existing hour row prunes nothing'
);

-- The first request of an outcome in an hour makes a row, and prunes.
select public.webhook_receipt_record('webhook-elevenlabs-post-call', 'config_read_failed');
select is(
  (select count(*)::int from public.webhook_receipts
    where webhook = 'webhook-elevenlabs-post-call' and outcome = 'stale_event'),
  0,
  'a new hour row drops this webhook''s rows older than 30 days'
);
select is(
  (select count(*)::int from public.webhook_receipts where webhook = 'some-other-webhook'),
  1,
  'and leaves another webhook''s rows alone'
);

select * from finish();
rollback;
