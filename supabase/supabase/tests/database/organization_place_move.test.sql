-- MESITA-7477 — a place moves to another person only 24 hours after the offer,
-- never offered while guests hold credit, at most 10 offers a day, and the
-- move writes what guests held into place_owner_changes in its own transaction.

begin;

create extension if not exists pgtap with schema public;

select plan(36);

-- Ana (a) owns places 1 to 5; Beto (b) and Dani (d) edit place 1 and Caro (c)
-- reads it. Caro owns place 9, where Ana and Dani are her team. Eli (e) is a
-- guest, and a stranger to every place.
insert into auth.users (id, email) select ('00000000-0000-4000-8000-0000000' || x || '7477')::uuid, x || '@7477.test' from unnest(array['a', 'b', 'c', 'd', 'e']) x;
insert into public.consumers (id) select ('00000000-0000-4000-8000-0000000' || x || '7477')::uuid from unnest(array['a', 'b', 'c', 'd', 'e']) x;
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-0000007477' || lpad(n::text, 2, '0'))::uuid, 'mesita-7477-' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from unnest(array[1, 2, 3, 4, 5, 9]) n;

create function pg_temp.who(x text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000' || x || '7477')::uuid $$;
create function pg_temp.place(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000007477' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.org(x text default 'a') returns uuid language sql as $$ select id from public.organizations where owner_id = pg_temp.who(x) $$;
-- Who sits at a place, "a:owner c:viewer".
create function pg_temp.seats(n int) returns text language sql as $$
  select coalesce(string_agg(substr(consumer_id::text, 32, 1) || ':' || role, ' ' order by consumer_id), '') from public.place_members
   where place_id = pg_temp.place(n) and revoked_at is null;
$$;
create function pg_temp.moved(n int, p_action text, p_actor text, p_owed bigint default null, p_currency text default null) returns jsonb language sql as $$
  select public.organization_place_move(pg_temp.place(n), p_action, pg_temp.who(p_actor),
    case when p_action = 'offer' then null else p_actor || '@7477.test' end, 'test', false, p_owed, p_currency) $$;
create function pg_temp.offer(n int, p_to text) returns jsonb language sql as $$
  select public.organization_place_move(pg_temp.place(n), 'offer', pg_temp.who('a'), p_to || '@7477.test', 'test', false, null, null) $$;
create function pg_temp.age(n int, p_age interval) returns void language sql as $$
  update public.organization_places set move_at = now() - p_age where place_id = pg_temp.place(n) $$;
create function pg_temp.prove(x text, n int) returns uuid language sql as $$
  select public.place_verification_approve(pg_temp.place(n), pg_temp.who(x), 'review', 365) $$;
-- Eli holds a paid MX$200 voucher with its MX$20 at the place.
create function pg_temp.credit(n int) returns void language plpgsql as $$
declare
  v_id uuid := ('00000000-0000-4000-8000-00000c7477' || lpad(n::text, 2, '0'))::uuid;
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (v_id, pg_temp.who('e'), pg_temp.place(n), 20000, 'mxn', 'open', 'acct_test_7477_' || n, 'voucher_200', 2000, 0, 'cs_test_7477_' || n);
  perform public.wallet_credit_purchase(v_id, 'pi_test_7477_' || n, now() - interval '2 days', now() - interval '2 days');
  update public.wallet_purchases set paid_at = now() - interval '2 days' where id = v_id;
end $$;

do $$
begin
  perform pg_temp.prove('a', n) from generate_series(1, 5) n;
  perform pg_temp.prove('c', 9);
end $$;
insert into public.place_members (place_id, consumer_id, method, expires_at, role) values
  (pg_temp.place(1), pg_temp.who('b'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(1), pg_temp.who('d'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(1), pg_temp.who('c'), 'invite', 'infinity', 'viewer'),
  (pg_temp.place(9), pg_temp.who('a'), 'invite', 'infinity', 'editor'),
  (pg_temp.place(9), pg_temp.who('d'), 'invite', 'infinity', 'editor');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
select pg_temp.place(n), 'acct_test_7477_' || n, false, true from unnest(array[2, 5]) n;

select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_owner_changes'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_owner_changes')
    and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
                     where has_table_privilege(r, 'public.place_owner_changes', p))
    and not has_table_privilege('service_role', 'public.place_owner_changes', 'INSERT')
    and not has_function_privilege('authenticated', 'public.organization_place_move(uuid, text, uuid, text, text, boolean, bigint, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_guest_credit_batch(uuid[], boolean)', 'EXECUTE'),
  'the record is written only by the move, and both are service-role only'
);

-- The 24 hours, and an offer that ended.
select is(pg_temp.offer(1, 'c') ->> 'code', 'ok', 'the owner offers a place nobody holds credit at');
select is(pg_temp.moved(1, 'accept', 'c') ->> 'code', 'too_soon', 'it cannot be accepted in its first 24 hours');
select is((pg_temp.moved(1, 'accept', 'c') ->> 'opens_at')::timestamptz,
  (select move_at + interval '24 hours' from public.organization_places where place_id = pg_temp.place(1)), 'and the answer says when it can');
select is(pg_temp.moved(1, 'accept', 'e') ->> 'code', 'no_offer', 'another email has no offer');
select pg_temp.age(1, '31 days');
select is(pg_temp.moved(1, 'accept', 'e') ->> 'code', 'no_offer', 'and learns nothing from an old one');
select is(pg_temp.moved(1, 'accept', 'c') ->> 'code', 'expired', 'the person it was for is told it ended');
select is(pg_temp.moved(1, 'decline', 'c') ->> 'code', 'expired', 'on a decline too');

-- Accepting: seats, the people told, the record.
select pg_temp.age(1, '25 hours');
create temp table took as select pg_temp.moved(1, 'accept', 'c') as j;
select is((select j ->> 'code' from took), 'ok', 'after 24 hours they accept, sending no amount');
select is((select (j ->> 'from')::uuid from took), pg_temp.who('a'), 'the answer names the owner it left');
select is((select j -> 'ended' from took), jsonb_build_array(pg_temp.who('b')), 'and the one person whose seat ended: not Dani, who is on the new owner''s team');
select is((select j -> 'owed_cents' from took), 'null'::jsonb, 'a place with no Commerce account owes no amount');
select is(pg_temp.seats(1), 'a:editor c:owner d:editor', 'a viewer who accepts is the owner; the old owner stays only as the new owner''s team');
select is(
  (select string_agg(concat_ws('|', substr(from_owner::text, 32, 1), substr(to_owner::text, 32, 1), via, coalesce(owed_cents::text, '-'), coalesce(currency, '-'), substr(actor_id::text, 32, 1)), ',')
     from public.place_owner_changes where place_id = pg_temp.place(1)),
  'a|c|move|-|-|c', 'the move wrote one record');
select ok((select (j ->> 'already')::boolean and j ->> 'code' = 'ok' from (select pg_temp.moved(1, 'accept', 'c') as j) x), 'accepting again answers ok, already');
select is((select count(*)::int from public.place_owner_changes), 1, 'and writes nothing more');
select throws_ok($$update public.place_owner_changes set owed_cents = 1$$, '23514', null, 'the record is never edited');
select throws_ok($$delete from public.place_owner_changes$$, '55000', null, 'nor deleted');

-- Guest credit.
do $$ begin perform pg_temp.offer(2, 'c'); perform pg_temp.credit(2); end $$;
select is(pg_temp.offer(2, 'c') - 'ok', '{"code": "credit", "owed_cents": 22000, "currency": "mxn"}'::jsonb, 'a place whose guests hold credit cannot be offered');
select is((select move_to_email from public.organization_places where place_id = pg_temp.place(2)), 'c@7477.test', 'an offer made before they bought still stands');
select pg_temp.age(2, '25 hours');
select is(pg_temp.moved(2, 'accept', 'c', 10000, 'mxn') - 'ok', '{"code": "changed", "owed_cents": 22000, "currency": "mxn"}'::jsonb,
  'more credit than the acceptor was shown asks again');
select is(pg_temp.moved(2, 'accept', 'c', 22000, 'usd') ->> 'code', 'changed', 'so does another currency');
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents)
values (pg_temp.who('f'), pg_temp.who('e'), pg_temp.place(2), 20000, 'mxn', 'open', 'acct_test_7477_2', 'voucher_200', 2000, 0);
select is(pg_temp.moved(2, 'accept', 'c', 22000, 'mxn') ->> 'code', 'in_flight', 'a payment on its way makes the accept wait');
update public.wallet_purchases set status = 'needs_review' where id = pg_temp.who('f');
update public.wallet_purchases set status = 'failed' where id = pg_temp.who('f');
select is(pg_temp.moved(2, 'accept', 'c', 30000, 'MXN') ->> 'code', 'ok', 'less credit than shown goes through');
select is(
  (select concat_ws('|', substr(from_owner::text, 32, 1), substr(to_owner::text, 32, 1), via, owed_cents, currency, livemode::text)
     from public.place_owner_changes where place_id = pg_temp.place(2)),
  'a|c|move|22000|mxn|false', 'and the record keeps what guests held then, not what was sent');

-- Ten offers a day. Ana has made two.
select is((select count(*)::int from generate_series(1, 8) where pg_temp.offer(3, 'e') ->> 'code' = 'ok'), 8, 'an owner makes ten offers in 24 hours');
select is(pg_temp.offer(3, 'e') ->> 'code', 'too_many', 'and not an eleventh');
update public.organizations set move_offers_since = now() - interval '25 hours' where id = pg_temp.org();
select is(pg_temp.offer(3, 'e') ->> 'code', 'ok', 'a day later they can again');

-- Accept against a cancel, and against Closing.
select pg_temp.age(3, '25 hours');
do $$ begin perform pg_temp.moved(3, 'cancel', 'a'); end $$;
select is(pg_temp.moved(3, 'accept', 'e') ->> 'code', 'no_offer', 'an offer the owner cancelled cannot be accepted');
do $$ begin perform pg_temp.offer(5, 'e'); perform pg_temp.credit(5); perform pg_temp.age(5, '25 hours'); end $$;
select is(public.organization_place_close(pg_temp.org(), pg_temp.place(5), pg_temp.who('a'), 'close', false, 'test') ->> 'code', 'closing', 'the owner starts taking the offered place out');
select is(pg_temp.moved(5, 'accept', 'e') ->> 'code', 'no_offer', 'which ends its offer');
update public.organization_places set move_to_email = 'e@7477.test', move_at = now() - interval '25 hours' where place_id = pg_temp.place(5);
select is(pg_temp.moved(5, 'accept', 'e') ->> 'code', 'no_offer', 'and a Closing place is never accepted');

-- The door of the deploy before, and the page's read.
select is(public.organization_place_move(pg_temp.place(3), 'offer', pg_temp.who('a'), 'e@7477.test', 'test') ->> 'code', 'retry', 'the old 5-argument form offers nothing');
select is(public.organization_place_move(pg_temp.place(3), 'cancel', pg_temp.who('a'), null, 'test') ->> 'code', 'ok', 'and still ends an offer');
select is((select concat_ws('|', owed_cents, currency, blocked::text) from public.place_guest_credit_batch(array[pg_temp.place(5)], false)), '22000|mxn|true', 'the page reads what guests hold');
select is((select concat_ws('|', owed_cents, blocked::text) from public.place_guest_credit_batch(array[pg_temp.place(3)], false)), '0|false', 'and that a place with none can be offered');

select * from finish();
rollback;
