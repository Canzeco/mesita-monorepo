-- MESITA-7114: Mesita makes no refunds. First of two steps. The functions stop
-- using the refund tables in this change; a migration drops the tables once
-- that code is live (contract drops, supabase/CLAUDE.md). Until then the empty
-- place_refund_guests points at no guest, so closing an account need not ask it.
alter table public.place_refund_guests drop constraint place_refund_guests_consumer_id_fkey;
