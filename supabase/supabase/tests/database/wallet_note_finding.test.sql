-- MESITA-5888 — a fee finding that comes back after an admin resolved it
-- lists again, an unresolved one is only bumped, a finding carries its
-- subject's Stripe mode, and clients cannot write one.

begin;

create extension if not exists pgtap with schema public;

select plan(8);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5888');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5888');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000005888', 'mesita-5888-probe', 'active', 'generating', 'MXN', 'Finding Probe');

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id, livemode)
values ('00000000-0000-4000-8000-0000000d5888', '00000000-0000-4000-8000-0000000a5888',
        '00000000-0000-4000-8000-000000005888', 100000, 'mxn', 'open', 'acct_test_5888',
        'voucher_1000', 15000, 5000, 'cs_test_5888_a', false);

select ok(
  not has_function_privilege('authenticated', 'public.wallet_note_finding(text, text, uuid, jsonb)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_note_finding(text, text, uuid, jsonb)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_note_finding(text, text, uuid, jsonb)', 'EXECUTE'),
  'only the server writes a finding'
);

create temp table ids (n int, id uuid);
insert into ids select 1, public.wallet_note_finding('fee_returned_failed', 'purchase', '00000000-0000-4000-8000-0000000d5888', '{"try":1}');

select is(
  (select livemode from public.wallet_reconcile_findings where id = (select id from ids where n = 1)),
  false,
  'a purchase finding carries the purchase''s Stripe mode'
);

-- Unresolved and seen again: the same finding, bumped.
insert into ids select 2, public.wallet_note_finding('fee_returned_failed', 'purchase', '00000000-0000-4000-8000-0000000d5888', '{"try":2}');
select is((select id from ids where n = 2), (select id from ids where n = 1), 'an unresolved finding seen again keeps its id');
select is((select detail ->> 'try' from public.wallet_reconcile_findings where id = (select id from ids where n = 2)), '2', 'and takes the new detail');

-- An admin resolves it; the problem comes back on the same purchase.
insert into public.wallet_money_issue_resolutions (subject_kind, subject_id, note)
select 'finding', id, 'refunded the fee by hand' from ids where n = 2;
update public.wallet_reconcile_findings set first_seen_at = now() - interval '40 days' where id = (select id from ids where n = 2);

insert into ids select 3, public.wallet_note_finding('fee_returned_failed', 'purchase', '00000000-0000-4000-8000-0000000d5888', '{"try":3}');
select isnt((select id from ids where n = 3), (select id from ids where n = 2), 'a resolved finding that recurs takes a new id');
select ok(
  not exists (select 1 from public.wallet_money_issue_resolutions r
               where r.subject_kind = 'finding' and r.subject_id = (select id from ids where n = 3)),
  'so no resolution hides it'
);
select ok(
  exists (select 1 from public.wallet_money_issue_resolutions r
           where r.subject_kind = 'finding' and r.subject_id = (select id from ids where n = 2)),
  'the earlier resolution stays as the record'
);
select is(
  (select count(*)::int from public.wallet_reconcile_findings
    where check_key = 'fee_returned_failed' and subject_id = '00000000-0000-4000-8000-0000000d5888'
      and first_seen_at > now() - interval '1 day'),
  1,
  'still one finding for the purchase, first seen again now'
);

select * from finish();
rollback;
