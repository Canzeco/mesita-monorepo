-- MESITA-7480 — Mesita staff change a place's owner: every old seat ends, the
-- guest credit it carried is recorded in the same transaction, and a Closing
-- place or one with a pending offer goes over clean.

begin;

create extension if not exists pgtap with schema public;

select plan(19);

-- Ana (a) owns places 1 and 2; Beto (b) and Dani (d) edit both, Caro (c) reads
-- place 1. Caro owns place 9, where Dani is her team. Eli (e) is a guest.
insert into auth.users (id, email) select ('00000000-0000-4000-8000-0000000' || x || '7480')::uuid, x || '@7480.test' from unnest(array['a', 'b', 'c', 'd', 'e', 'f']) x;
insert into public.consumers (id) select ('00000000-0000-4000-8000-0000000' || x || '7480')::uuid from unnest(array['a', 'b', 'c', 'd', 'e']) x;
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-0000007480' || lpad(n::text, 2, '0'))::uuid, 'mesita-7480-' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from unnest(array[1, 2, 9]) n;

create function pg_temp.who(x text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000' || x || '7480')::uuid $$;
create function pg_temp.place(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000007480' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.seats(n int) returns text language sql as $$
  select coalesce(string_agg(substr(consumer_id::text, 32, 1) || ':' || role, ' ' order by consumer_id), '') from public.place_members
   where place_id = pg_temp.place(n) and revoked_at is null;
$$;
-- Staff (f) make x the owner of place n.
create function pg_temp.give(n int, x text) returns jsonb language plpgsql as $$
begin
  return public.place_transfer_owner(pg_temp.place(n),
    (select id from public.place_members where place_id = pg_temp.place(n) and consumer_id = pg_temp.who(x) and revoked_at is null),
    pg_temp.who('f'), 'staff@7480.test', false);
end $$;

do $$
begin
  perform public.place_verification_approve(pg_temp.place(n), pg_temp.who('a'), 'review', 365) from unnest(array[1, 2]) n;
  perform public.place_verification_approve(pg_temp.place(9), pg_temp.who('c'), 'review', 365);
end $$;
insert into public.place_members (place_id, consumer_id, method, expires_at, role) values
  (pg_temp.place(1), pg_temp.who('b'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(1), pg_temp.who('d'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(1), pg_temp.who('c'), 'invite', 'infinity', 'viewer'),
  (pg_temp.place(2), pg_temp.who('b'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(9), pg_temp.who('d'), 'invite', 'infinity', 'editor');
insert into public.place_invites (place_id, email, invited_by) values (pg_temp.place(1), 'late@7480.test', pg_temp.who('a'));

select is(pg_temp.give(1, 'e') ->> 'code', 'not_an_editor', 'a person with no seat there cannot be made the owner');
select is(pg_temp.give(1, 'a') ->> 'code', 'not_an_editor', 'nor the person who already owns it');

-- A pending offer, then the transfer.
do $$ begin
  perform public.organization_place_move(pg_temp.place(1), 'offer', pg_temp.who('a'), 'e@7480.test', 'test', false, null, null);
end $$;
create temp table took as select pg_temp.give(1, 'c') as j;
select is((select j ->> 'code' from took), 'ok', 'staff make the viewer the owner at once');
select is((select (j ->> 'from')::uuid from took), pg_temp.who('a'), 'the answer names the owner it left');
select is((select j -> 'ended' from took), jsonb_build_array(pg_temp.who('b')), 'and the one person whose seat ended: not Dani, who is on the new owner''s team');
select is(pg_temp.seats(1), 'c:owner d:editor', 'the old owner and the old team keep no seat');
select is((select organization_id from public.organization_places where place_id = pg_temp.place(1)),
  (select id from public.organizations where owner_id = pg_temp.who('c')), 'the place is in the new owner''s organization');
select ok((select move_to_email is null and move_at is null from public.organization_places where place_id = pg_temp.place(1)), 'the old owner''s offer is gone');
select is((select count(*)::int from public.place_invites where place_id = pg_temp.place(1) and accepted_at is null and revoked_at is null), 0, 'and so are the open invites');
select is(
  (select string_agg(concat_ws('|', substr(from_owner::text, 32, 1), substr(to_owner::text, 32, 1), via, coalesce(owed_cents::text, '-'), substr(actor_id::text, 32, 1)), ',')
     from public.place_owner_changes where place_id = pg_temp.place(1)),
  'a|c|staff|-|f', 'the transfer wrote one record, naming the staff member');
select ok((select (j ->> 'already')::boolean and j ->> 'code' = 'ok' from (select pg_temp.give(1, 'c') as j) x), 'pressing it again answers ok, already');
select is((select count(*)::int from public.place_owner_changes), 1, 'and writes nothing more');

-- Guests hold MX$220 at place 2, and the owner is taking it out.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values (pg_temp.place(2), 'acct_test_7480_2', false, true);
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.who('e'), pg_temp.who('e'), pg_temp.place(2), 20000, 'mxn', 'open', 'acct_test_7480_2', 'voucher_200', 2000, 0, 'cs_test_7480_2');
select is(pg_temp.give(2, 'b') ->> 'code', 'in_flight', 'a payment on its way makes it wait');
do $$ begin
  perform public.wallet_credit_purchase(pg_temp.who('e'), 'pi_test_7480_2', now() - interval '2 days', now() - interval '2 days');
  update public.wallet_purchases set paid_at = now() - interval '2 days' where id = pg_temp.who('e');
end $$;
select is(public.organization_place_close((select id from public.organizations where owner_id = pg_temp.who('a')), pg_temp.place(2), pg_temp.who('a'), 'close', false, 'test') ->> 'code',
  'closing', 'the owner starts taking the place out');
select is(pg_temp.give(2, 'b') - 'from' - 'to' - 'ended' - 'ok', '{"code": "ok", "owed_cents": 22000, "currency": "mxn"}'::jsonb, 'staff can still give a Closing place away');
select is((select concat_ws('|', via, owed_cents, currency, livemode::text) from public.place_owner_changes where place_id = pg_temp.place(2)),
  'staff|22000|mxn|false', 'and the record keeps what guests held');
select ok((select closing_at is null from public.organization_places where place_id = pg_temp.place(2)), 'it is not Closing for its new owner');

select is(public.place_transfer_owner(pg_temp.place(2), gen_random_uuid()) ->> 'code', 'retry', 'the old 2-argument form changes nothing');
select ok(not has_function_privilege('authenticated', 'public.place_transfer_owner(uuid, uuid, uuid, text, boolean)', 'EXECUTE'), 'and the new one is service-role only');

select * from finish();
rollback;
