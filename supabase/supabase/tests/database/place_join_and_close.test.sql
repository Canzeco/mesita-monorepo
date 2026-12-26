-- MESITA-7447, MESITA-7469, MESITA-7554 — a second proof asks and never takes
-- a seat, a place moves to another person only when they accept, and a place
-- leaves only once its guests hold no credit there. A team is one place's.
-- MESITA-7658: Commerce first. A place whose signed Commerce account is open
-- does not leave, even owing nothing; it leaves once that account is settled.

begin;

create extension if not exists pgtap with schema public;

select plan(51);

-- Ana (a) owns places 1 and 2; Beto (b) edits both; Caro (c) proves place 1
-- too; Dani (d) is a stranger.
insert into auth.users (id, email) select ('00000000-0000-4000-8000-0000000' || x || '7447')::uuid, x || '@7447.test' from unnest(array['a', 'b', 'c', 'd']) x;
insert into public.consumers (id) select ('00000000-0000-4000-8000-0000000' || x || '7447')::uuid from unnest(array['a', 'b', 'c', 'd']) x;
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-00000001747' || n)::uuid, 'mesita-7447-' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from generate_series(1, 3) n;

create function pg_temp.who(x text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000' || x || '7447')::uuid $$;
create function pg_temp.place(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000001747' || n)::uuid $$;
create function pg_temp.seats(x text) returns text language sql as $$
  select coalesce(string_agg(right(place_id::text, 1) || ':' || role, ' ' order by place_id), '') from public.place_members
   where consumer_id = pg_temp.who(x) and revoked_at is null;
$$;
create function pg_temp.asked(x text) returns uuid language sql as $$
  select id from public.place_join_requests where consumer_id = pg_temp.who(x) and status = 'waiting' $$;
create function pg_temp.move(n int, p_action text, p_actor text, p_email text default null) returns text language sql as $$
  select public.place_transfer(pg_temp.place(n), p_action, pg_temp.who(p_actor), p_email, 'test', false, null, null) ->> 'code' $$;
-- An offer can be accepted 24 hours after it was made (MESITA-7477).
create function pg_temp.age(n int, p_age interval) returns void language sql as $$
  update public.place_handovers set move_at = now() - p_age where place_id = pg_temp.place(n) $$;
create function pg_temp.prove(x text, n int) returns uuid language sql as $$
  select (internal.place_verification_grant(pg_temp.place(n), pg_temp.who(x), 'review', null, null, null) ->> 'member_id')::uuid $$;
create function pg_temp.decide(n int, p_request uuid, p_role text) returns text language sql as $$
  select public.place_join_decide(pg_temp.place(n), p_request, p_role, pg_temp.who('a'), 'test') ->> 'code' $$;
create function pg_temp.close(n int, p_owner text, p_action text default 'close') returns jsonb language sql as $$
  select public.place_close(pg_temp.place(n), pg_temp.who(p_owner), p_action, false, 'test') $$;

select ok(pg_temp.prove('a', 1) is not null, 'the first proof on a place gives its owner seat');
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values (pg_temp.place(1), pg_temp.who('b'), 'invite', 'infinity', 'editor');
select ok(pg_temp.prove('a', 2) is not null, 'and on the next place');
select is(pg_temp.seats('b'), '1:editor', 'a team is one place''s: the next place has its own');
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values (pg_temp.place(2), pg_temp.who('b'), 'invite', 'infinity', 'editor');

select ok(
  not has_table_privilege('authenticated', 'public.place_join_requests', 'SELECT')
    and (select relrowsecurity from pg_class where oid = 'public.place_join_requests'::regclass)
    and not has_function_privilege('authenticated', 'public.place_join_decide(uuid, uuid, text, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_close(uuid, uuid, text, boolean, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_member_leave(uuid, uuid)', 'EXECUTE'),
  'every door here is service-role only'
);

-- Asking to join.
select is(pg_temp.prove('c', 1), null, 'a second proof gives no seat id');
select is(pg_temp.seats('c'), '', 'and no seat');
select ok(pg_temp.asked('c') is not null, 'it asks the owner');
select is((select pg_temp.prove('c', 1)), null, 'proving again asks nothing new');
select is((select count(*)::int from public.place_join_requests), 1, 'one waiting request per person and place');
select is(pg_temp.decide(1, gen_random_uuid(), 'editor'), 'not_found', 'an unknown request is refused');
select is(pg_temp.decide(2, pg_temp.asked('c'), 'editor'), 'not_found', 'and one asked at another place');
select is(pg_temp.decide(1, pg_temp.asked('c'), null), 'ok', 'the owner declines');
select is(pg_temp.seats('c'), '', 'a decline gives no seat');
select is((select pg_temp.prove('c', 1)), null, 'a proof right after a decline');
select ok(pg_temp.asked('c') is null, 'does not ask again');
update public.place_join_requests set decided_at = now() - interval '31 days' where consumer_id = pg_temp.who('c');
select pg_temp.prove('c', 1);
select is(pg_temp.decide(1, pg_temp.asked('c'), 'viewer'), 'ok', 'after 30 days it asks again and is accepted');
select is(pg_temp.seats('c'), '1:viewer', 'as the role the owner picked, on that place only');
select pg_temp.prove('d', 1);
update public.place_join_requests set created_at = now() - interval '31 days' where id = pg_temp.asked('d');
select is(pg_temp.decide(1, pg_temp.asked('d'), 'editor'), 'not_found', 'a request over 30 days old is not accepted');

-- Moving a place to another person.
select is(pg_temp.move(2, 'offer', 'b', 'd@7447.test'), 'not_found', 'only the owner offers a place');
select is(pg_temp.move(2, 'offer', 'a', 'A@7447.test'), 'yourself', 'never to themself');
select is(pg_temp.move(2, 'offer', 'a', 'nobody'), 'bad_email', 'and only to an email');
select is(pg_temp.move(2, 'offer', 'a', ' D@7447.test '), 'ok', 'the owner offers it to a person by email');
select is((select move_to_email from public.place_handovers where place_id = pg_temp.place(2)), 'd@7447.test', 'kept as they sign in with it');
select is(pg_temp.seats('a'), '1:owner 2:owner', 'nothing changes until they accept');
select is(pg_temp.move(2, 'accept', 'c', 'c@7447.test'), 'no_offer', 'nobody else can accept');
do $$ begin perform pg_temp.move(2, 'cancel', 'a'); end $$;
select is(pg_temp.move(2, 'accept', 'd', 'd@7447.test'), 'no_offer', 'a cancelled offer is gone');
do $$ begin perform pg_temp.move(2, 'offer', 'a', 'd@7447.test'); end $$;
select pg_temp.age(2, '31 days');
select is(pg_temp.move(2, 'accept', 'd', 'd@7447.test'), 'expired', 'an offer over 30 days old has ended');
do $$ begin perform pg_temp.move(2, 'offer', 'a', 'd@7447.test'); end $$;
select is(pg_temp.move(2, 'decline', 'd', 'd@7447.test'), 'ok', 'they can decline');
select is(pg_temp.move(2, 'accept', 'd', 'd@7447.test'), 'no_offer', 'and then there is nothing to accept');
do $$ begin perform pg_temp.move(2, 'offer', 'a', 'd@7447.test'); end $$;
select pg_temp.age(2, '25 hours');
-- Pending asks at the place: an open invite and a waiting join request.
insert into public.place_invites (place_id, email, invited_by) values (pg_temp.place(2), 'late@7447.test', pg_temp.who('a'));
insert into public.place_join_requests (place_id, consumer_id, method) values (pg_temp.place(2), pg_temp.who('c'), 'review');
select is(pg_temp.move(2, 'accept', 'd', 'd@7447.test'), 'ok', 'they accept');
select is(pg_temp.seats('a') || ' / ' || pg_temp.seats('b') || ' / ' || pg_temp.seats('c') || ' / ' || pg_temp.seats('d'),
  '1:owner / 1:editor / 1:viewer / 2:owner', 'the place is theirs and everyone who was there is out');
select is(
  (select count(*) from public.place_invites where place_id = pg_temp.place(2) and revoked_at is not null) || '/'
    || (select count(*) from public.place_join_requests where place_id = pg_temp.place(2) and status = 'expired' and decided_at is not null),
  '1/1', 'its open invite and its waiting join request end with the move (MESITA-7842)');
select pg_temp.prove('a', 3);
-- Pending asks at the place: an open invite and a waiting join request.
insert into public.place_invites (place_id, email, invited_by) values (pg_temp.place(3), 'late@7447.test', pg_temp.who('a'));
insert into public.place_join_requests (place_id, consumer_id, method) values (pg_temp.place(3), pg_temp.who('c'), 'review');
select is(pg_temp.close(3, 'a') ->> 'code', 'removed', 'a place nobody holds credit at leaves at once');
select is(
  (select count(*) from public.place_invites where place_id = pg_temp.place(3) and revoked_at is not null) || '/'
    || (select count(*) from public.place_join_requests where place_id = pg_temp.place(3) and status = 'expired' and decided_at is not null),
  '1/1', 'and its open invite and waiting join request end with it (MESITA-7842)');

-- Taking a place out.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values (pg_temp.place(1), 'acct_test_7447', false, true);
-- Offered while its guests hold nothing: an offer is refused once they do.
do $$ begin perform pg_temp.move(1, 'offer', 'a', 'd@7447.test'); end $$;
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.who('e'), pg_temp.who('d'), pg_temp.place(1), 20000, 'mxn', 'open', 'acct_test_7447', 'voucher_200', 2000, 0, 'cs_test_7447');
select public.wallet_credit_purchase(pg_temp.who('e'), 'pi_test_7447', now() - interval '2 days', now() - interval '2 days');
update public.wallet_purchases set paid_at = now() - interval '2 days' where id = pg_temp.who('e');
select is(pg_temp.close(1, 'b') ->> 'code', 'not_found', 'only the owner takes a place out');
select is(
  pg_temp.close(1, 'a') - 'ok',
  '{"code": "closing", "owed_cents": 22000, "currency": "mxn", "commerce": "open"}'::jsonb,
  'a place whose guests hold credit starts closing and keeps its team'
);
select ok((select move_to_email is null from public.place_handovers where place_id = pg_temp.place(1)), 'its offer to another person ends');
select is(pg_temp.move(1, 'offer', 'a', 'd@7447.test'), 'closing', 'and it cannot be offered while it closes');
select ok(not exists (select 1 from public.loyalty_cards_contracts where place_id = pg_temp.place(1)), 'with no Commerce signature on file');
select is((select limit_cents from public.place_credit_room_batch(array[pg_temp.place(1)], false)), 0::bigint, 'it still has no room to sell');
select is((select count(*)::int from public.places_awaiting_signature(array[pg_temp.place(1)])), 1, 'and it is listed as not selling');
update public.places set currency = 'USD' where id = pg_temp.place(1);
select is(pg_temp.close(1, 'a') ->> 'code', 'closing', 'credit sold in another currency keeps it too');
update public.places set currency = 'MXN' where id = pg_temp.place(1);
select ok(internal.place_closing(pg_temp.place(1)) and pg_temp.seats('a') = '1:owner', 'it is still theirs while it closes');
select is(public.place_member_leave(pg_temp.place(1), pg_temp.who('a')), 'take_out', 'the owner cannot walk away from it instead');
select pg_temp.close(1, 'a', 'cancel');
select ok(not internal.place_closing(pg_temp.place(1)), 'the owner can cancel');

-- Commerce first (MESITA-7658): place 2 signs a Commerce account and sells nothing.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values (pg_temp.place(2), 'acct_test_7447_two', false, true);
select public.loyalty_cards_contract_resign(pg_temp.place(2), 'mxn', pg_temp.who('d'), 'd@7447.test', 'owner',
  (select version from public.credit_account_terms order by seq desc limit 1),
  (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null);
select is(
  pg_temp.close(2, 'd') - 'ok',
  '{"code": "closing", "owed_cents": 0, "currency": "mxn", "commerce": "open"}'::jsonb,
  'a place whose signed Commerce account is open does not leave, even owing nothing'
);
select is(pg_temp.seats('d'), '2:owner', 'its owner keeps it until the account ends');
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"commerce_terminate": true}'::jsonb where id = 1;
do $$ begin
  perform public.commerce_account_terminate(pg_temp.place(2),
    (select id from public.commerce_accounts where place_id = pg_temp.place(2)), 0, false, pg_temp.who('d'), 'owner', null);
end $$;
select is((select status from public.commerce_accounts where place_id = pg_temp.place(2)), 'settled', 'its Commerce account ends owing nothing: settled');
select is(pg_temp.close(2, 'd') ->> 'code', 'removed', 'and once it is settled the owner takes the place out');
select is(pg_temp.seats('a') || pg_temp.seats('b') || pg_temp.seats('c') || pg_temp.seats('d'), '1:owner1:editor1:viewer', 'and every seat there goes');
select ok(not exists (select 1 from public.place_handovers), 'and nothing waits on any place');

select * from finish();
rollback;
