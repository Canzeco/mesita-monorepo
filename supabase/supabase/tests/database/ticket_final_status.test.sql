-- MESITA-5547 (Tickets F9) — the database refuses a status outside the stored
-- set and any move out of a final status, on pay_bills (visit),
-- wallet_purchases (voucher) and wallet_gifts (gift). A purchase marked failed
-- or expired has one door out: paid, when Stripe completes the payment late.
--
-- THE PIN LINES ARE READ BY A SECOND TEST. Each
-- `select is(pg_temp.check_values(` line and each
-- `select is(internal.ticket_stored_final(` line below is also parsed by
-- _shared/guards/ticket-final-sql.test.ts, which holds the CHECKs to the
-- catalog's STORED_STATUSES and the final flags to the catalog's own, and
-- refuses a stored value with no line. Keep one call per line, literals only.
--
-- Two writers at once on one row: ticket_final_status_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(62);

-- ── Nobody but the service role runs the helper ─────────────────────────────
select ok(
  not has_function_privilege('anon', 'internal.ticket_stored_final(text,text)', 'execute')
  and not has_function_privilege('authenticated', 'internal.ticket_stored_final(text,text)', 'execute')
  and has_function_privilege('service_role', 'internal.ticket_stored_final(text,text)', 'execute'),
  'ticket_stored_final is service-role only, and the service role, which writes these tables, can run it');

-- ── One trigger per table, on every update of status ────────────────────────
create function pg_temp.guarded(p_table text, p_type text) returns boolean language sql as $$
  select exists (
    select 1 from pg_trigger t
     where t.tgrelid = ('public.' || p_table)::regclass and not t.tgisinternal and t.tgenabled = 'O'
       and pg_get_triggerdef(t.oid) like
           '%BEFORE UPDATE OF status ON public.' || p_table || ' FOR EACH ROW EXECUTE FUNCTION %ticket_refuse_final_move(''' || p_type || ''')')
$$;
select ok(pg_temp.guarded('pay_bills', 'visit'), 'pay_bills: a trigger judges every update of status as a visit');
select ok(pg_temp.guarded('wallet_purchases', 'voucher'), 'wallet_purchases: a trigger judges every update of status as a voucher');
select ok(pg_temp.guarded('wallet_gifts', 'gift'), 'wallet_gifts: a trigger judges every update of status as a gift');

-- ── The stored sets: each table's validated CHECK on status ─────────────────
-- The values of a validated CHECK that constrains status alone, sorted.
create function pg_temp.check_values(p_table text, p_name text) returns text[] language sql as $$
  select array_agg(m[1] order by m[1])
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g') m
   where c.conrelid = ('public.' || p_table)::regclass and c.conname = p_name and c.contype = 'c' and c.convalidated
     and pg_get_constraintdef(c.oid) like 'CHECK ((status = ANY (ARRAY[%'
$$;
select is(pg_temp.check_values('pay_bills', 'pay_bills_status_check'), array['accepted', 'cancelled', 'declined', 'expired', 'open', 'paid', 'sent'], 'visit: pay_bills.status holds the seven stored values and no other');
select is(pg_temp.check_values('wallet_purchases', 'wallet_purchases_status_chk'), array['expired', 'failed', 'needs_review', 'open', 'opening', 'paid', 'partly_refunded', 'refunded'], 'voucher: wallet_purchases.status holds the eight stored values and no other');
select is(pg_temp.check_values('wallet_gifts', 'wallet_gifts_status_check'), array['claimed', 'open', 'taken_back'], 'gift: wallet_gifts.status holds the three stored values and no other');

-- ── Which stored values are final ───────────────────────────────────────────
select is(internal.ticket_stored_final('visit', 'open'), false, 'visit: open is not final');
select is(internal.ticket_stored_final('visit', 'sent'), false, 'visit: sent is not final');
select is(internal.ticket_stored_final('visit', 'accepted'), false, 'visit: accepted is not final');
select is(internal.ticket_stored_final('visit', 'declined'), false, 'visit: a declined bill can be sent again');
select is(internal.ticket_stored_final('visit', 'paid'), true, 'visit: paid is final');
select is(internal.ticket_stored_final('visit', 'cancelled'), true, 'visit: cancelled is final');
select is(internal.ticket_stored_final('visit', 'expired'), true, 'visit: expired is final');
select is(internal.ticket_stored_final('voucher', 'opening'), false, 'voucher: opening is not final');
select is(internal.ticket_stored_final('voucher', 'open'), false, 'voucher: open is not final');
select is(internal.ticket_stored_final('voucher', 'paid'), false, 'voucher: paid is not final, a refund or the bank can reach it');
select is(internal.ticket_stored_final('voucher', 'partly_refunded'), false, 'voucher: a part refund is not final, a second refund moves it');
select is(internal.ticket_stored_final('voucher', 'needs_review'), false, 'voucher: needs_review is not final');
select is(internal.ticket_stored_final('voucher', 'failed'), true, 'voucher: failed is final');
select is(internal.ticket_stored_final('voucher', 'expired'), true, 'voucher: expired is final');
select is(internal.ticket_stored_final('voucher', 'refunded'), true, 'voucher: refunded is final');
select is(internal.ticket_stored_final('gift', 'open'), false, 'gift: open is not final');
select is(internal.ticket_stored_final('gift', 'claimed'), true, 'gift: claimed is final');
select is(internal.ticket_stored_final('gift', 'taken_back'), true, 'gift: taken back is final');
select is(internal.ticket_stored_final('reservation', 'declined'), null::boolean, 'a ticket type with no table here has no answer');

-- ── Fixtures ────────────────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a5547', 'maria.lopez.5547@example.com'),
  ('00000000-0000-4000-8000-0000000b5547', 'ana.ruiz.5547@example.com');
insert into public.consumers (id, full_name) values
  ('00000000-0000-4000-8000-0000000a5547', 'Maria Lopez'),
  ('00000000-0000-4000-8000-0000000b5547', 'Ana Ruiz');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015547', 'mesita-5547-final', 'active', 'generating', 'MXN', 'Final Status Probe');
update public.place_google set google_name = 'Final Status Probe' where place_id = '00000000-0000-4000-8000-000000015547';

-- Bill n of Maria at the probe place.
create function pg_temp.bill(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000002' || p_n::text || '5547')::uuid; $$;
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                              held_at, paid_at, ended_by)
values
  (pg_temp.bill(1), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   false, 'mxn', 'paid', 1, 15000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '3 hours', now() - interval '3 hours',
   'cash', 0, 15000, 0, now() - interval '3 hours', now() - interval '3 hours', null),
  (pg_temp.bill(2), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   false, 'mxn', 'cancelled', 1, 9000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '5 hours', now() - interval '5 hours',
   null, null, null, null, null, null, 'waiter'),
  (pg_temp.bill(3), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   false, 'mxn', 'expired', 1, 7000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '6 hours', now() - interval '6 hours',
   null, null, null, null, null, null, null),
  (pg_temp.bill(4), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   false, 'mxn', 'open', 0, null, 0, null, repeat('d', 64), now() + interval '10 minutes', now() + interval '10 minutes',
   null, null, null, null, null, null, null);

-- Purchase n of Maria at the probe place.
create function pg_temp.buy(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000001' || p_n::text || '5547')::uuid; $$;
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, refunded_cents, paid_at, stripe_checkout_session_id)
values
  (pg_temp.buy(1), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   20000, 'mxn', 'failed', 'acct_test_5547', 'voucher_200', 2000, 0, null, 'cs_test_5547_1'),
  (pg_temp.buy(2), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   20000, 'mxn', 'expired', 'acct_test_5547', 'voucher_200', 2000, 0, null, 'cs_test_5547_2'),
  (pg_temp.buy(3), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   20000, 'mxn', 'refunded', 'acct_test_5547', 'voucher_200', 2000, 20000, now() - interval '2 days', 'cs_test_5547_3'),
  (pg_temp.buy(4), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   20000, 'mxn', 'needs_review', 'acct_test_5547', 'voucher_200', 2000, 0, null, 'cs_test_5547_4'),
  (pg_temp.buy(5), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   20000, 'mxn', 'open', 'acct_test_5547', 'voucher_200', 2000, 0, null, 'cs_test_5547_5'),
  (pg_temp.buy(6), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547',
   20000, 'mxn', 'failed', 'acct_test_5547', 'voucher_200', 2000, 0, null, 'cs_test_5547_6');

-- Gift n from Maria at the probe place.
create function pg_temp.gift(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000003' || p_n::text || '5547')::uuid; $$;
insert into public.wallet_gifts (id, sender_id, recipient_id, place_id, amount_cents, currency, livemode, token_hash,
                                 status, request_id, claimed_at, taken_back_at)
values
  (pg_temp.gift(1), '00000000-0000-4000-8000-0000000a5547', null,
   '00000000-0000-4000-8000-000000015547', 5000, 'mxn', false, repeat('1', 64), 'open',
   '00000000-0000-4000-8000-000000415547', null, null),
  (pg_temp.gift(2), '00000000-0000-4000-8000-0000000a5547', null,
   '00000000-0000-4000-8000-000000015547', 5000, 'mxn', false, repeat('2', 64), 'open',
   '00000000-0000-4000-8000-000000425547', null, null),
  (pg_temp.gift(3), '00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-0000000b5547',
   '00000000-0000-4000-8000-000000015547', 5000, 'mxn', false, repeat('3', 64), 'claimed',
   '00000000-0000-4000-8000-000000435547', now(), null),
  (pg_temp.gift(4), '00000000-0000-4000-8000-0000000a5547', null,
   '00000000-0000-4000-8000-000000015547', 5000, 'mxn', false, repeat('4', 64), 'taken_back',
   '00000000-0000-4000-8000-000000445547', null, now());

-- ── Visit: nothing leaves paid, cancelled or expired ────────────────────────
select throws_ok($$update public.pay_bills set status = 'open', paid_at = null where id = pg_temp.bill(1)$$, '23514',
  'ticket_final_status: a visit ticket stored as paid is final and cannot become open',
  'refused: a paid bill reopened');
select throws_ok($$update public.pay_bills set status = 'cancelled', paid_at = null, ended_by = 'waiter' where id = pg_temp.bill(1)$$, '23514',
  'ticket_final_status: a visit ticket stored as paid is final and cannot become cancelled',
  'refused: a paid bill cancelled');
select throws_ok($$update public.pay_bills set status = 'open', ended_by = null where id = pg_temp.bill(2)$$, '23514',
  'ticket_final_status: a visit ticket stored as cancelled is final and cannot become open',
  'refused: a cancelled bill reopened, so a visit is never In progress again after it ended');
select throws_ok($$update public.pay_bills set status = 'expired' where id = pg_temp.bill(2)$$, '23514',
  'ticket_final_status: a visit ticket stored as cancelled is final and cannot become expired',
  'refused: a cancelled bill rewritten as expired, the other stored word of Cancelled');
select throws_ok($$update public.pay_bills set status = 'sent' where id = pg_temp.bill(3)$$, '23514',
  'ticket_final_status: a visit ticket stored as expired is final and cannot become sent',
  'refused: an expired bill sent again');
select lives_ok($$update public.pay_bills set status = 'paid', guest_label = 'Guest' where id = pg_temp.bill(1)$$,
  'a final bill can still be written with the status it has: only a move is judged');
select lives_ok($$update public.pay_bills set status = 'cancelled', ended_by = 'waiter' where id = pg_temp.bill(4)$$,
  'an open bill moves to cancelled');
select throws_ok($$update public.pay_bills set status = 'open', ended_by = null where id = pg_temp.bill(4)$$, '23514',
  'ticket_final_status: a visit ticket stored as cancelled is final and cannot become open',
  'and from that moment it is final');

-- ── Voucher: nothing leaves refunded; failed and expired have one door ──────
select throws_ok($$update public.wallet_purchases set status = 'open' where id = pg_temp.buy(1)$$, '23514',
  'ticket_final_status: a voucher ticket stored as failed is final and cannot become open',
  'refused: a failed purchase reopened');
select throws_ok($$update public.wallet_purchases set status = 'needs_review' where id = pg_temp.buy(1)$$, '23514',
  'ticket_final_status: a voucher ticket stored as failed is final and cannot become needs_review',
  'refused: a failed purchase sent to review');
select throws_ok($$update public.wallet_purchases set status = 'open' where id = pg_temp.buy(2)$$, '23514',
  'ticket_final_status: a voucher ticket stored as expired is final and cannot become open',
  'refused: an expired purchase reopened');
select throws_ok($$update public.wallet_purchases set status = 'failed' where id = pg_temp.buy(2)$$, '23514',
  'ticket_final_status: a voucher ticket stored as expired is final and cannot become failed',
  'refused: an expired purchase rewritten as failed, the other stored word of Failed');
select throws_ok($$update public.wallet_purchases set status = 'paid' where id = pg_temp.buy(3)$$, '23514',
  'ticket_final_status: a voucher ticket stored as refunded is final and cannot become paid',
  'refused: a refunded purchase paid again');
select throws_ok($$update public.wallet_purchases set status = 'partly_refunded', refunded_cents = 5000 where id = pg_temp.buy(3)$$, '23514',
  'ticket_final_status: a voucher ticket stored as refunded is final and cannot become partly_refunded',
  'refused: a whole refund rewritten as a part refund');

-- The door: Stripe completes a payment after the row was marked. The card was
-- charged, so the guest is credited.
select is(
  public.wallet_credit_purchase(p_purchase_id => pg_temp.buy(1), p_payment_intent => 'pi_test_5547_1',
                                p_available_at => now() - interval '1 minute',
                                p_bonus_available_at => now() - interval '1 minute') ->> 'outcome',
  'credited', 'a failed purchase Stripe completes late is credited');
select is(
  public.wallet_credit_purchase(p_purchase_id => pg_temp.buy(2), p_payment_intent => 'pi_test_5547_2',
                                p_available_at => now() - interval '1 minute',
                                p_bonus_available_at => now() + interval '3 hours') ->> 'outcome',
  'credited', 'an expired purchase Stripe completes late is credited');
select is(
  (select array_agg(status order by id) from public.wallet_purchases where id in (pg_temp.buy(1), pg_temp.buy(2))),
  array['paid', 'paid'], 'both are stored paid');
select is(
  (select available_cents::integer from public.wallet_balance('00000000-0000-4000-8000-0000000a5547',
     '00000000-0000-4000-8000-000000015547', 'mxn', false)),
  42000, 'the guest holds the credit: MX$200 and its MX$20 bonus landed, and the MX$200 of the second');

-- From paid, the refund's own moves still pass, and a replay on the final row
-- is answered without a write.
select is(
  public.wallet_refund_purchase(p_purchase_id => pg_temp.buy(1), p_amount_refunded => 5000) ->> 'status',
  'partly_refunded', 'a part refund moves paid to partly_refunded');
select is(
  public.wallet_refund_purchase(p_purchase_id => pg_temp.buy(1), p_amount_refunded => 20000) ->> 'status',
  'refunded', 'the rest moves partly_refunded to refunded');
select is(
  public.wallet_refund_purchase(p_purchase_id => pg_temp.buy(1), p_amount_refunded => 20000) ->> 'outcome',
  'already_applied', 'the same refund again changes nothing and is not refused');
select throws_ok($$update public.wallet_purchases set status = 'paid' where id = pg_temp.buy(1)$$, '23514',
  'ticket_final_status: a voucher ticket stored as refunded is final and cannot become paid',
  'and the refunded purchase is final');

-- The other writers' moves, as _shared/wallet/purchases.ts writes them.
select lives_ok($$update public.wallet_purchases set status = 'open', settle_tries = 0, stripe_error = null
                   where id = pg_temp.buy(4) and status = 'needs_review' and paid_at is null$$,
  'Retry settle: a purchase in review that was never paid goes back to open');
select lives_ok($$update public.wallet_purchases set status = 'failed', stripe_error = 'card_declined'
                   where id = pg_temp.buy(5) and status in ('opening', 'open')$$,
  'an open purchase moves to failed');
select is(
  (select array_agg(status order by id) from public.wallet_purchases where id in (pg_temp.buy(4), pg_temp.buy(5))),
  array['open', 'failed'], 'both moves were written');

-- ── A value outside the stored set ──────────────────────────────────────────
select throws_ok($$update public.pay_bills set status = 'waiting_bill' where id = pg_temp.bill(4)$$, '23514',
  'ticket_final_status: a visit ticket stored as cancelled is final and cannot become waiting_bill',
  'refused: a final bill given a word no bill holds');
select throws_ok($$insert into public.pay_bills (consumer_id, place_id, livemode, currency, status, staff_key_hash, expires_at)
                    values ('00000000-0000-4000-8000-0000000a5547', '00000000-0000-4000-8000-000000015547', false, 'mxn',
                            'in_progress', repeat('d', 64), now() + interval '10 minutes')$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_status_check"',
  'refused: a bill stored with the catalog''s word instead of a stored one');
select throws_ok($$update public.wallet_purchases set status = 'processing' where id = pg_temp.buy(4)$$, '23514',
  'new row for relation "wallet_purchases" violates check constraint "wallet_purchases_status_chk"',
  'refused: an open purchase given a word no purchase holds');
select throws_ok($$update public.wallet_gifts set status = 'sent' where id = pg_temp.gift(2)$$, '23514',
  'new row for relation "wallet_gifts" violates check constraint "wallet_gifts_status_check"',
  'refused: an open gift given a word no gift holds');

-- ── Gift: nothing leaves claimed or taken_back ──────────────────────────────
select throws_ok($$update public.wallet_gifts set status = 'open', claimed_at = null, recipient_id = null where id = pg_temp.gift(3)$$, '23514',
  'ticket_final_status: a gift ticket stored as claimed is final and cannot become open',
  'refused: a claimed gift reopened');
select throws_ok($$update public.wallet_gifts set status = 'taken_back', claimed_at = null, taken_back_at = now() where id = pg_temp.gift(3)$$, '23514',
  'ticket_final_status: a gift ticket stored as claimed is final and cannot become taken_back',
  'refused: a claimed gift taken back');
select throws_ok($$update public.wallet_gifts set status = 'open', taken_back_at = null where id = pg_temp.gift(4)$$, '23514',
  'ticket_final_status: a gift ticket stored as taken_back is final and cannot become open',
  'refused: a gift taken back reopened');
select throws_ok($$update public.wallet_gifts set status = 'claimed', taken_back_at = null, claimed_at = now(),
                          recipient_id = '00000000-0000-4000-8000-0000000b5547' where id = pg_temp.gift(4)$$, '23514',
  'ticket_final_status: a gift ticket stored as taken_back is final and cannot become claimed',
  'refused: a gift taken back claimed');
select is(
  public.wallet_claim_gift(p_token_hash => repeat('1', 64), p_recipient_id => '00000000-0000-4000-8000-0000000b5547',
                           p_livemode => false) ->> 'outcome',
  'claimed', 'an open gift is claimed');
select is(
  public.wallet_take_back_gift(p_gift_id => pg_temp.gift(2), p_sender_id => '00000000-0000-4000-8000-0000000a5547') ->> 'outcome',
  'taken_back', 'an open gift is taken back');
select throws_ok($$update public.wallet_gifts set status = 'taken_back', claimed_at = null, taken_back_at = now() where id = pg_temp.gift(1)$$, '23514',
  'ticket_final_status: a gift ticket stored as claimed is final and cannot become taken_back',
  'refused: the gift the friend just took, taken back by a direct write');

select * from finish();
rollback;
