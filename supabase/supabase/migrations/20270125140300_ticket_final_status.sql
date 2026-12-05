-- MESITA-5547 (Tickets F9; Pato, 2026-12-04, Genesis F, point 17): the
-- database refuses a move out of a final status on the three ticket tables,
-- pay_bills (visit), wallet_purchases (voucher) and wallet_gifts (gift).
--
-- THE STORED SETS ARE PINNED ALREADY. Each status column has a validated
-- CHECK holding exactly the values of the catalog's STORED_STATUSES:
--   pay_bills_status_check        (20261204130000_bills_one_row.sql)
--   wallet_purchases_status_chk   (20261107050000_w1a_ledger_on_connect.sql)
--   wallet_gifts_status_check     (20261109105400_wallet_send_credit.sql)
-- So this file adds no CHECK. tests/database/ticket_final_status.test.sql
-- reads the three out of pg_constraint, and
-- _shared/guards/ticket-final-sql.test.ts holds them to STORED_STATUSES.
--
-- THE RULE IS STATED ON STORED VALUES. The catalog
-- (_shared/tickets/catalog.ts) marks a status final: nothing leaves it. A
-- stored value is final when every row holding it reads as one final catalog
-- status, whatever its other columns and whatever the clock says:
--   visit    paid (Completed) · cancelled, expired (Cancelled)
--   voucher  failed, expired (Failed) · refunded (Refunded)
--   gift     claimed (Received) · taken_back (Taken back)
-- partly_refunded and needs_review are not final as stored: the same row
-- reads Refunded or Disputed by its dispute, and a second refund moves it.
-- A status the clock gives a row (a bill past its ten minutes) is not stored,
-- so it is not judged here; the row's writers judge it.
--
-- ONE DOOR OUT, FOR MONEY. A failed or expired purchase may become paid, and
-- nothing else: Stripe can complete a payment after the row was marked
-- (wallet_credit_purchase, 20261129010000_prepay_only.sql). The card was
-- charged, so the guest gets the credit; refusing the move would keep their
-- money and give nothing.
--
-- The writers, read before the triggers were written. None leaves a final
-- value except that door, so no writer changes:
--   pay_bills         pay_bill_send, _accept, _decline, _end, _pay,
--                     _receive, _cash_receive: each returns before its
--                     UPDATE on a paid, cancelled or expired bill.
--   wallet_purchases  wallet_credit_purchase (opening, open, failed, expired
--                     to paid), wallet_refund_purchase (from paid,
--                     partly_refunded, needs_review; a refunded row has
--                     nothing left to refund and returns already_applied),
--                     wallet_give_up (from opening, open), and
--                     _shared/wallet/purchases.ts, whose every status write
--                     filters on opening, open or needs_review.
--   wallet_gifts      wallet_claim_gift and wallet_take_back_gift: from open
--                     only.
--
-- A trigger reads nothing but the row being written. BEFORE UPDATE fires on
-- the row's newest version, after a concurrent writer of the same row has
-- committed, so two writers at once are judged one after the other
-- (ticket_final_status_concurrent.test.sql). Nothing stored changes: every
-- row passes, since a trigger judges moves, not rows. Safe to run again.

-- Is this stored value final for this ticket type? Null for a type that has
-- no table here.
create or replace function public.ticket_stored_final(p_type text, p_status text)
returns boolean language sql immutable set search_path = public as $$
  select case p_type
    when 'visit' then p_status in ('paid', 'cancelled', 'expired')
    when 'voucher' then p_status in ('failed', 'expired', 'refunded')
    when 'gift' then p_status in ('claimed', 'taken_back')
  end
$$;

-- The trigger of the three tables; its one argument is the ticket type.
-- A type it does not know is refused too: a mis-wired trigger never lets a
-- move through. Trigger functions live in schema internal, never an RPC
-- (MESITA-5454); security definer like the rest, so any writer may fire it.
create or replace function internal.ticket_refuse_final_move()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_type text := tg_argv[0];
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if public.ticket_stored_final(v_type, old.status) is not false then
    -- The one door: a payment Stripe completed late.
    if v_type = 'voucher' and old.status in ('failed', 'expired') and new.status = 'paid' then
      return new;
    end if;
    raise exception 'ticket_final_status: a % ticket stored as % is final and cannot become %',
      v_type, old.status, new.status
      using errcode = 'check_violation', table = tg_table_name, column = 'status';
  end if;
  return new;
end
$$;

revoke all on function public.ticket_stored_final(text, text) from public, anon, authenticated;
revoke all on function internal.ticket_refuse_final_move() from public, anon, authenticated;
grant execute on function public.ticket_stored_final(text, text) to service_role;

drop trigger if exists pay_bills_final_status on public.pay_bills;
create trigger pay_bills_final_status
  before update of status on public.pay_bills
  for each row execute function internal.ticket_refuse_final_move('visit');

drop trigger if exists wallet_purchases_final_status on public.wallet_purchases;
create trigger wallet_purchases_final_status
  before update of status on public.wallet_purchases
  for each row execute function internal.ticket_refuse_final_move('voucher');

drop trigger if exists wallet_gifts_final_status on public.wallet_gifts;
create trigger wallet_gifts_final_status
  before update of status on public.wallet_gifts
  for each row execute function internal.ticket_refuse_final_move('gift');
