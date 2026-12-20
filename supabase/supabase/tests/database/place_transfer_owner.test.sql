-- MESITA-7481 — Mesita staff make a member of a place's team its owner: every
-- other seat ends, a pending offer and Closing end with the old owner, and the
-- guest credit the place carried is recorded in the same transaction.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

-- Ana (a) owns places 1 to 3; at place 1 Beto (b) and Dani (d) edit and Caro
-- (c) reads; Beto edits place 2. Caro owns place 9, where Ana and Dani are her
-- team. Nobody owns place 4, where Beto edits. Eli (e) is a guest; Sam (s) is
-- Mesita staff.
insert into auth.users (id, email) select ('00000000-0000-4000-8000-0000000' || x || '7481')::uuid, x || '@7481.test' from unnest(array['a', 'b', 'c', 'd', 'e']) x;
insert into public.consumers (id) select ('00000000-0000-4000-8000-0000000' || x || '7481')::uuid from unnest(array['a', 'b', 'c', 'd', 'e']) x;
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-0000007481' || lpad(n::text, 2, '0'))::uuid, 'mesita-7481-' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from unnest(array[1, 2, 3, 4, 9]) n;

create function pg_temp.who(x text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000' || x || '7481')::uuid $$;
create function pg_temp.sam() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000000ff81'::uuid $$;
create function pg_temp.place(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000007481' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.letter(p uuid) returns text language sql as $$ select substr(p::text, 32, 1) $$;
create function pg_temp.seats(n int) returns text language sql as $$
  select coalesce(string_agg(pg_temp.letter(consumer_id) || ':' || role, ' ' order by consumer_id), '') from public.place_members
   where place_id = pg_temp.place(n) and revoked_at is null;
$$;
create function pg_temp.seat(n int, x text) returns uuid language sql as $$
  select id from public.place_members where place_id = pg_temp.place(n) and consumer_id = pg_temp.who(x) and revoked_at is null $$;
create function pg_temp.hand(n int, p_seat uuid) returns jsonb language sql as $$
  select public.place_transfer_owner(pg_temp.place(n), p_seat, pg_temp.sam(), 'sam@mesita.test', false) $$;
create function pg_temp.record(n int) returns text language sql as $$
  select string_agg(concat_ws('|', coalesce(pg_temp.letter(from_owner), '-'), pg_temp.letter(to_owner), via, coalesce(owed_cents::text, '-'),
                              coalesce(currency, '-'), livemode::text, (actor_id = pg_temp.sam())::text), ',')
    from public.place_owner_changes where place_id = pg_temp.place(n) $$;

do $$
begin
  perform public.place_verification_approve(pg_temp.place(n), pg_temp.who('a'), 'review', 365) from generate_series(1, 3) n;
  perform public.place_verification_approve(pg_temp.place(9), pg_temp.who('c'), 'review', 365);
end $$;
insert into public.place_members (place_id, consumer_id, method, expires_at, role) values
  (pg_temp.place(1), pg_temp.who('b'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(1), pg_temp.who('d'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(1), pg_temp.who('c'), 'invite', 'infinity', 'viewer'),
  (pg_temp.place(2), pg_temp.who('b'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(4), pg_temp.who('b'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(9), pg_temp.who('a'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(9), pg_temp.who('d'), 'invite', 'infinity', 'editor');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values (pg_temp.place(2), 'acct_test_7481_2', false, true);

select ok(
  not has_function_privilege('authenticated', 'public.place_transfer_owner(uuid, uuid, uuid, text, boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.place_transfer_owner(uuid, uuid, uuid, text, boolean)', 'EXECUTE'),
  'the transfer is service-role only'
);

-- Who can be made the owner.
select is(pg_temp.hand(1, gen_random_uuid()) ->> 'code', 'not_an_editor', 'a person with no seat there cannot be made the owner');
select is(pg_temp.hand(1, pg_temp.seat(2, 'b')) ->> 'code', 'not_an_editor', 'nor one with a seat at another place only by that seat');
select is(pg_temp.hand(1, pg_temp.seat(1, 'a')) ->> 'code', 'not_an_editor', 'nor the owner again');

-- The seats, the offer, the invites and the requests.
insert into public.place_invites (place_id, email, invited_by) values (pg_temp.place(1), 'new@7481.test', pg_temp.who('a'));
insert into public.place_join_requests (place_id, consumer_id, method) values (pg_temp.place(1), pg_temp.who('e'), 'review');
select is(public.organization_place_move(pg_temp.place(1), 'offer', pg_temp.who('a'), 'e@7481.test', 'test', false, null, null) ->> 'code', 'ok', 'the owner has offered the place to someone');
create temp table handed as select pg_temp.seat(1, 'c') as seat;
create temp table took as select pg_temp.hand(1, (select seat from handed)) as j;
select is((select concat_ws('|', j ->> 'code', pg_temp.letter((j ->> 'from')::uuid), pg_temp.letter((j ->> 'to')::uuid)) from took), 'ok|a|c', 'staff make a viewer the owner');
select is((select j -> 'ended' from took), jsonb_build_array(pg_temp.who('b')), 'one person besides the old owner lost their seat: not Dani, who is on the new owner''s team');
select is(pg_temp.seats(1), 'a:editor c:owner d:editor', 'the old team is gone; Ana and Dani are there only as Caro''s team');
select is(
  (select concat_ws('|', pg_temp.letter(o.owner_id), coalesce(op.move_to_email, '-'), coalesce(op.closing_at::text, '-'))
     from public.organization_places op join public.organizations o on o.id = op.organization_id where op.place_id = pg_temp.place(1)),
  'c|-|-', 'the place is the new owner''s and the offer ended');
select is(
  (select count(*)::int from public.place_invites where place_id = pg_temp.place(1) and accepted_at is null and revoked_at is null)
    + (select count(*)::int from public.place_join_requests where place_id = pg_temp.place(1) and status = 'waiting'),
  0, 'open invites and requests ended too');
select is(pg_temp.record(1), 'a|c|staff|-|-|false|true', 'one record, by the staff member, with no amount where no Commerce account was');
select ok((select (j ->> 'ok')::boolean and (j ->> 'already')::boolean from (select pg_temp.hand(1, (select seat from handed)) as j) x), 'pressing again answers ok, already');
select is((select count(*)::int from public.place_owner_changes where place_id = pg_temp.place(1)), 1, 'and writes nothing more');

-- A place whose guests hold credit: a payment on its way waits, Closing does not.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-00000c748102', pg_temp.who('e'), pg_temp.place(2), 20000, 'mxn', 'open', 'acct_test_7481_2', 'voucher_200', 2000, 0, 'cs_test_7481_2');
select is(pg_temp.hand(2, pg_temp.seat(2, 'b')) ->> 'code', 'in_flight', 'a payment on its way would settle with the old owner, so it waits');
select is(pg_temp.seats(2), 'a:owner b:editor', 'and nothing changed');
do $$
begin
  perform public.wallet_credit_purchase('00000000-0000-4000-8000-00000c748102', 'pi_test_7481_2', now() - interval '2 days', now() - interval '2 days');
  update public.wallet_purchases set paid_at = now() - interval '2 days' where id = '00000000-0000-4000-8000-00000c748102';
end $$;
select is(public.organization_place_close((select id from public.organizations where owner_id = pg_temp.who('a')), pg_temp.place(2), pg_temp.who('a'), 'close', false, 'test') ->> 'code',
  'closing', 'the owner is taking the place out while guests hold credit');
select is(pg_temp.hand(2, pg_temp.seat(2, 'b')) - array['ok', 'from', 'to', 'ended'], '{"code": "ok", "owed_cents": 22000, "currency": "mxn"}'::jsonb, 'staff can still hand it over');
select is(
  (select concat_ws('|', pg_temp.seats(2), pg_temp.letter(o.owner_id), coalesce(op.closing_at::text, '-'))
     from public.organization_places op join public.organizations o on o.id = op.organization_id where op.place_id = pg_temp.place(2)),
  'b:owner|b|-', 'it is the new owner''s, and no longer Closing');
select is(pg_temp.record(2), 'a|b|staff|22000|mxn|false|true', 'and the record keeps what guests held');

-- A place nobody owned, and the door of the deploy before.
do $$ begin perform pg_temp.hand(4, pg_temp.seat(4, 'b')); end $$;
select is(pg_temp.record(4), '-|b|staff|-|-|false|true', 'a place with no owner can get one');
select is(public.place_transfer_owner(pg_temp.place(3), pg_temp.seat(3, 'a')) ->> 'code', 'retry', 'the old 2-argument form changes nothing');

select * from finish();
rollback;
