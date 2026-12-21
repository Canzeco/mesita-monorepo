-- MESITA-7275 — remove the dormant guest auto-suspension (the expand step).
--
-- Nothing called consumer_bill_closed() (Pay has no waiter closing a bill),
-- so no closure was recorded and no guest was ever suspended: production
-- held 0 closures and 0 suspensions when this was written. The guest doors
-- stop reading consumer_suspensions (refuseSuspended is gone) and the two
-- admin functions that read or ended a suspension are deleted in this PR.
--
-- The two empty tables, and guest_suspensions over them, are dropped by
-- MESITA-7614 once no deployed function reads them (expand/contract).

drop function if exists public.consumer_bill_closed(uuid, uuid, timestamptz);
