-- MESITA-5632 (Genesis F, point 17; follow-up of MESITA-5613): the table
-- refuses the bill rows on which the two copies of the bill's status rule
-- would disagree. billState() in _shared/bills/pay-bill.ts answers the bill
-- reads; place_monitor_list holds a SQL copy that answers Business › Monitor.
-- MESITA-5613 pinned the two to each other on every row a writer produces.
-- Four rows were left that no writer produces and nothing refused:
--
--   1. paid, with ended_by or left_by: the Monitor lists it twice, once as
--      paid and once as not paid.
--   2. accepted, a payment going through (charging_at), with ended_by or
--      left_by: the Monitor lists it as not paid while its status reads
--      In progress.
--   3. not_mine without the guest's cancel: the SQL says Cancelled (Not my
--      bill), billState() says In progress on an accepted bill.
--   4. ending_at with neither ended_by nor left_by: billState() says
--      Cancelled on an accepted bill, the Monitor leaves it out.
--
-- The writers, read before constraining (all in 20261204130000_bills_one_row):
--   pay_bill_end      refuses a paid bill and one with charging_at; it writes
--                     ended_by or left_by, and on an accepted bill ending_at
--                     and status cancelled / expired, in one statement.
--   pay_bill_decline  the only writer of not_mine; it writes status
--                     'cancelled' and ended_by 'guest' in the same statement,
--                     and refuses an accepted or paid bill.
--   pay_bill_receive, pay_bill_cash_receive, pay_bill_accept  the only
--                     writers of charging_at; each refuses an ended bill.
--   pay_bill_pay      the only writer of 'paid'; from an accepted bill only.
-- The clock's sweep ends a bill through pay_bill_end. So each rule below is
-- what its one writer already does, and no writer needs a change.
--
-- Added NOT VALID, then validated, in the one transaction of this file: the
-- table is locked until it commits, a moment at the size of pay_bills. Safe
-- to run again.

alter table public.pay_bills drop constraint if exists pay_bills_paid_not_ended;
alter table public.pay_bills add constraint pay_bills_paid_not_ended
  check (status <> 'paid' or (ended_by is null and left_by is null)) not valid;

alter table public.pay_bills drop constraint if exists pay_bills_charging_not_ended;
alter table public.pay_bills add constraint pay_bills_charging_not_ended
  check (status <> 'accepted' or charging_at is null or (ended_by is null and left_by is null)) not valid;

alter table public.pay_bills drop constraint if exists pay_bills_not_mine_guest_cancelled;
alter table public.pay_bills add constraint pay_bills_not_mine_guest_cancelled
  check (not not_mine or (status = 'cancelled' and ended_by is not distinct from 'guest')) not valid;

alter table public.pay_bills drop constraint if exists pay_bills_ending_has_who;
alter table public.pay_bills add constraint pay_bills_ending_has_who
  check (ending_at is null or ended_by is not null or left_by is not null) not valid;

alter table public.pay_bills validate constraint pay_bills_paid_not_ended;
alter table public.pay_bills validate constraint pay_bills_charging_not_ended;
alter table public.pay_bills validate constraint pay_bills_not_mine_guest_cancelled;
alter table public.pay_bills validate constraint pay_bills_ending_has_who;
