-- MESITA-7119: the second step of MESITA-7118. No waiter phone is paired any
-- more: anyone who scans the guest's QR takes the payment (Pato, 2026-12-15).
-- The functions stopped using this table in #6909. It never held a row, and
-- nothing in the database refers to it.
--
-- Stays: place_scan_epochs, staff's switch that signs a place's waiters out.

-- contract-drop-ok: #6909
drop table public.place_waiter_phones;
