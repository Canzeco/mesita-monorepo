-- MESITA-5138: Admin needs to see a dispute or chargeback on a voucher
-- purchase the moment Stripe opens it, not only once a lost dispute moves
-- money. connect-events.ts's charge.dispute.created / charge.dispute.closed
-- handler (MESITA-3460) already runs on every Connect dispute, but it only
-- ever wrote the DB on a closed-and-lost one; "opened", "won" and
-- "warning_closed" were a console.log line and nothing else, so Admin had no
-- way to know a dispute even existed until it was already lost.
--
-- Two columns on wallet_purchases carry the last dispute Stripe sent for
-- that purchase's PaymentIntent (a basket's followers included, same spread
-- as a refund): dispute_status holds Stripe's own Dispute.status string,
-- disputed_at the event's own created time. Written for a voucher purchase
-- only (voucher is not null) — a Pay tab's wallet_payments dispute is
-- unaffected, as before. Never cleared, so admin-web-get-voucher-sales can
-- read it straight back for the alert Pato sees in Admin › Offers.
--
-- Nothing here moves credit: that stays the refund RPCs' job, reached only
-- from a closed-and-lost dispute, p_reason dispute_lost.

alter table public.wallet_purchases
  add column if not exists dispute_status text,
  add column if not exists disputed_at timestamptz;

alter table public.wallet_purchases drop constraint if exists wallet_purchases_dispute_status_chk;
alter table public.wallet_purchases add constraint wallet_purchases_dispute_status_chk check (
  dispute_status is null or dispute_status in (
    'warning_needs_response', 'warning_under_review', 'warning_closed',
    'needs_response', 'under_review', 'charge_refunded', 'won', 'lost'
  )
);

comment on column public.wallet_purchases.dispute_status is
  'MESITA-5138: Stripe''s Dispute.status as of the last charge.dispute.created or charge.dispute.closed event on this purchase''s PaymentIntent. Null when it was never disputed. Written by connect-events.ts for a voucher purchase only (voucher is not null); never cleared back to null.';
comment on column public.wallet_purchases.disputed_at is
  'MESITA-5138: when Stripe sent that last dispute event (its own created time), for the Admin alert''s age. Null until the first dispute.';

create index if not exists wallet_purchases_disputed_idx on public.wallet_purchases (disputed_at desc) where dispute_status is not null;
