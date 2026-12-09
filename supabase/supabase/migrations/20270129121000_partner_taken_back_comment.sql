-- MESITA-6539: the column comment on partner_commissions.taken_back_cents
-- said a part refund takes back 30% of the refunded amount. The commission
-- has been 50% since MESITA-6526, and the take-back is the commission
-- restated on what the charge kept (commissionCents in
-- _shared/partners/commission.ts, PARTNER_COMMISSION_PERCENT in
-- _shared/partners/code.ts). The comment now names the constant, not a number.
--
-- Comment only: no column, row or key changes.

comment on column public.partner_commissions.taken_back_cents is
  'MESITA-5786 How much of this commission was taken back after a refund or a dispute: all of it for a full refund or a dispute, PARTNER_COMMISSION_PERCENT (_shared/partners/code.ts) of the refunded amount (half up) for a part refund. reversed_cents + owed_back_cents once settled.';
