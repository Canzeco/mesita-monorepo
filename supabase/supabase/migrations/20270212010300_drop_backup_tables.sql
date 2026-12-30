-- MESITA-8200: the seven backup tables that earlier column and table drops
-- left behind go. Each was a copy kept for a rollback of its own migration,
-- all of them landed and live; nothing reads one (production, 2026-12-30: no
-- function, view, cron job or foreign key names them).
--
-- Five were empty. The other two held one row of old settings each, written
-- here so nothing is lost:
--   cashback_defaults_fee_range_7939_backup: voucher_fee_min_bps 500,
--     voucher_fee_max_bps 500
--   place_categories_7997_backup: slug 'undefined', label '❓ Undefined',
--     section 'Food & Nightlife', sort_order 999
--
-- Rollback: none needed; the values are above.

drop table if exists internal.cashback_defaults_fee_range_7939_backup;
drop table if exists internal.place_categories_7997_backup;
drop table if exists internal.consumer_push_sends_reservation_outcome_7878_backup;
drop table if exists internal.pay_bills_token_hash_7933_backup;
drop table if exists internal.place_enrichment_runs_actor_user_id_7994_backup;
drop table if exists internal.place_manual_premier_ended_by_7833_backup;
drop table if exists internal.places_credit_limit_cents_7991_backup;
