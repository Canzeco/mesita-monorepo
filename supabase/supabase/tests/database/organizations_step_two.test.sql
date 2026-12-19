-- MESITA-7447 — a second proof asks and never takes a seat, an organization
-- changes hands whole and only when accepted, and a place leaves only once its
-- guests hold no credit there.

begin;

create extension if not exists pgtap with schema public;

select plan(39);

-- Ana (a) owns places 1 and 2 in one organization; Beto (b) edits both; Caro
-- (c) proves place 1 too; Dani (d) is a stranger.
insert into auth.users (id) select ('00000000-0000-4000-8000-0000000' || x || '7447')::uuid from unnest(array['a', 'b', 'c', 'd']) x;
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
create function pg_temp.org() returns uuid language sql as $$ select id from public.organizations where name = 'Probe group' $$;
create function pg_temp.asked(x text) returns uuid language sql as $$
  select id from public.place_join_requests where consumer_id = pg_temp.who(x) and status = 'waiting' $$;
create function pg_temp.hand(p_action text, p_actor text, p_to text default null) returns text language sql as $$
  select public.organization_handover(pg_temp.org(), p_action, pg_temp.who(p_actor), pg_temp.who(p_to)) ->> 'code' $$;
create function pg_temp.prove(x text, n int) returns uuid language sql as $$
  select public.place_verification_approve(pg_temp.place(n), pg_temp.who(x), 'review', 365) $$;

select ok(pg_temp.prove('a', 1) is not null and pg_temp.prove('a', 2) is not null, 'the first proof on a place gives its owner seat');
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values (pg_temp.place(1), pg_temp.who('b'), 'invite', 'infinity', 'editor');
select public.organization_save(pg_temp.who('a'), null, 'Probe group', array[pg_temp.place(1), pg_temp.place(2)],
  jsonb_build_array(jsonb_build_object('consumer_id', pg_temp.who('b'), 'role', 'editor')), 'test');

select ok(
  not has_table_privilege('authenticated', 'public.place_join_requests', 'SELECT')
    and (select relrowsecurity from pg_class where oid = 'public.place_join_requests'::regclass)
    and not has_function_privilege('authenticated', 'public.organization_handover(uuid, text, uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.organization_join_decide(uuid, uuid, text, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.organization_place_close(uuid, uuid, uuid, text, boolean, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.organization_delete(uuid, uuid)', 'EXECUTE'),
  'step 2 is service-role only'
);

-- Asking to join.
select is(pg_temp.prove('c', 1), null, 'a second proof gives no seat id');
select is(pg_temp.seats('c'), '', 'and no seat');
select ok(pg_temp.asked('c') is not null, 'it asks the owner');
select is((select pg_temp.prove('c', 1)), null, 'proving again asks nothing new');
select is((select count(*)::int from public.place_join_requests), 1, 'one waiting request per person and place');
select is(public.organization_join_decide(pg_temp.org(), gen_random_uuid(), 'editor', pg_temp.who('a'), 'test') ->> 'code', 'not_found', 'an unknown request is refused');
select is(public.organization_join_decide(pg_temp.org(), pg_temp.asked('c'), null, pg_temp.who('a'), 'test') ->> 'code', 'ok', 'the owner declines');
select is(pg_temp.seats('c'), '', 'a decline gives no seat');
select is((select pg_temp.prove('c', 1)), null, 'a proof right after a decline');
select ok(pg_temp.asked('c') is null, 'does not ask again');
update public.place_join_requests set decided_at = now() - interval '31 days' where consumer_id = pg_temp.who('c');
select pg_temp.prove('c', 1);
select is(public.organization_join_decide(pg_temp.org(), pg_temp.asked('c'), 'viewer', pg_temp.who('a'), 'test') ->> 'code', 'ok', 'after 30 days it asks again and is accepted');
select is(pg_temp.seats('c'), '1:viewer 2:viewer', 'as the role the owner picked, on every place');
select pg_temp.prove('d', 1);
update public.place_join_requests set created_at = now() - interval '31 days' where id = pg_temp.asked('d');
select is(public.organization_join_decide(pg_temp.org(), pg_temp.asked('d'), 'editor', pg_temp.who('a'), 'test') ->> 'code', 'not_found', 'a request over 30 days old is not accepted');

-- Handing over.
select is(pg_temp.hand('offer', 'b', 'b'), 'not_found', 'only the owner offers');
select is(pg_temp.hand('offer', 'a', 'd'), 'not_member', 'only to someone on the team');
select is(pg_temp.hand('offer', 'a', 'b'), 'ok', 'the owner offers it to a member');
select is(pg_temp.seats('a'), '1:owner 2:owner', 'nothing changes until they accept');
select is(pg_temp.hand('accept', 'c'), 'no_offer', 'nobody else can accept');
do $$ begin perform pg_temp.hand('cancel', 'a'); end $$;
select is(pg_temp.hand('accept', 'b'), 'no_offer', 'a cancelled offer is gone');
do $$ begin perform pg_temp.hand('offer', 'a', 'c'); end $$;
select public.organization_member_set(pg_temp.org(), pg_temp.who('c'), null, 'test');
select ok((select handover_to is null from public.organizations where id = pg_temp.org()), 'taking the person off the team ends their offer');
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
select pg_temp.place(n), pg_temp.who('c'), 'invite', 'infinity', 'viewer' from generate_series(1, 2) n;
update public.organizations set handover_to = pg_temp.who('c'), handover_at = now() - interval '1 day' where id = pg_temp.org();
select is(pg_temp.hand('accept', 'c'), 'not_member', 'an offer older than the seat is not accepted');
do $$ begin perform pg_temp.hand('offer', 'a', 'b'); end $$;
select pg_temp.prove('a', 3);
select public.organization_save(pg_temp.who('a'), pg_temp.org(), 'Probe group', array[pg_temp.place(3)],
  jsonb_build_array(jsonb_build_object('consumer_id', pg_temp.who('b'), 'role', 'editor'),
                    jsonb_build_object('consumer_id', pg_temp.who('c'), 'role', 'viewer')), 'test');
select is(pg_temp.hand('accept', 'b'), 'no_offer', 'one more place ends the offer');
select public.organization_place_close(pg_temp.org(), pg_temp.place(3), pg_temp.who('a'), 'close', false, 'test');
do $$ begin perform pg_temp.hand('offer', 'a', 'b'); end $$;
select is(pg_temp.hand('accept', 'b'), 'ok', 'they accept');
select is(pg_temp.seats('a') || ' / ' || pg_temp.seats('b'), '1:editor 2:editor / 1:owner 2:owner', 'every owner seat moves and the old owner stays as an editor');
select is((select count(*)::int from public.organization_places where organization_id = pg_temp.org()), 2, 'and every place stays in the organization');

-- Taking a place out.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values (pg_temp.place(1), 'acct_test_7447', false, true);
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.who('e'), pg_temp.who('d'), pg_temp.place(1), 20000, 'mxn', 'open', 'acct_test_7447', 'voucher_200', 2000, 0, 'cs_test_7447');
select public.wallet_credit_purchase(pg_temp.who('e'), 'pi_test_7447', now() - interval '2 days', now() - interval '2 days');
update public.wallet_purchases set paid_at = now() - interval '2 days' where id = pg_temp.who('e');
select is(public.organization_place_close(pg_temp.org(), pg_temp.place(1), pg_temp.who('a'), 'close', false, 'test') ->> 'code', 'not_found', 'only the owner takes a place out');
select is(
  public.organization_place_close(pg_temp.org(), pg_temp.place(1), pg_temp.who('b'), 'close', false, 'test') - 'ok',
  '{"code": "closing", "owed_cents": 22000, "currency": "mxn"}'::jsonb,
  'a place whose guests hold credit starts closing and keeps its team'
);
select ok(not exists (select 1 from public.loyalty_cards_contracts where place_id = pg_temp.place(1)), 'with no Commerce signature on file');
select is((select limit_cents from public.place_credit_room_batch(array[pg_temp.place(1)], false)), 0::bigint, 'it still has no room to sell');
select is((select count(*)::int from public.places_awaiting_signature(array[pg_temp.place(1)])), 1, 'and it is listed as not selling');
update public.places set currency = 'USD' where id = pg_temp.place(1);
select is(public.organization_place_close(pg_temp.org(), pg_temp.place(1), pg_temp.who('b'), 'close', false, 'test') ->> 'code', 'closing', 'credit sold in another currency keeps it too');
update public.places set currency = 'MXN' where id = pg_temp.place(1);
select ok(internal.place_closing(pg_temp.place(1)) and pg_temp.seats('b') = '1:owner 2:owner', 'it is still theirs while it closes');
select is(public.place_member_leave(pg_temp.place(1), pg_temp.who('b')), 'take_out', 'the owner cannot walk away from it instead');
select public.organization_place_close(pg_temp.org(), pg_temp.place(1), pg_temp.who('b'), 'cancel', false, 'test');
select ok(not internal.place_closing(pg_temp.place(1)), 'the owner can cancel');
select is(public.organization_place_close(pg_temp.org(), pg_temp.place(2), pg_temp.who('b'), 'close', false, 'test') ->> 'code', 'removed', 'a place nobody holds credit at leaves at once');
select is(pg_temp.seats('a') || pg_temp.seats('b') || pg_temp.seats('c'), '1:editor1:owner1:viewer', 'and every seat there goes');
select is(public.organization_delete(pg_temp.org(), pg_temp.who('b')) ->> 'code', 'has_places', 'an organization that holds a place is not deleted');

select * from finish();
rollback;
