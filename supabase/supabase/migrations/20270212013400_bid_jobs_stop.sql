-- MESITA-8242: the Bid Credits code is deleted (Pato, 2027-01-02: "REMOVE
-- IT"). This stops its two minute jobs, because what they call is going:
--
--   · push-bids     called the Edge Function cron-bid-pushes, deleted in the
--                   same pull request.
--   · expire-bids   called public.wallet_bids_expire(). No bid can be sent any
--                   more, and production never held one (read 2027-01-02).
--
-- settle-wallet is shared with vouchers and bills and stays. No table, row,
-- column or function is dropped here: the deployed functions may still name
-- them until this pull request's deploy is live.
--
-- Idempotent: a job that is already gone is not touched.

select cron.unschedule(jobname)
  from cron.job
 where jobname in ('push-bids', 'expire-bids');
