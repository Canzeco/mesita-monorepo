-- MESITA-8046 (Pato, 2026-12-26): the two vouchers every place sells give a
-- smaller bonus.
--   Small  voucher_200   MX$200    +5%   (was +10%): the guest gets MX$210
--   Big    voucher_5000  MX$2,000  +10%  (was +20%): the guest gets MX$2,200
-- Medium (voucher_1000) is off sale (MESITA-6667); its number only keeps the
-- ladder CHECKs (Small <= Medium <= Big), so it moves to +10%, Big's.
-- Prices do not move. A bid keeps +30% and +40% (bid_config) and a Special
-- voucher its own bonus (app_config.special_config): neither is touched.
-- Only the package row and its seeds move: a stored purchase keeps the price
-- and the bonus it was bought with. Pato dictated these numbers, so the row
-- is set whatever it held.
--
-- Lock: one row of cashback_defaults, and ACCESS EXCLUSIVE on the table for
-- the three defaults (no rewrite).
--
-- Rollback: a follow-up migration that sets 1000 / 2000 / 2000 the same way.

update public.cashback_defaults
   set small_bonus_bps = 500,
       medium_bonus_bps = 1000,
       big_bonus_bps = 1000,
       updated_at = now(),
       updated_by = 'MESITA-8046'
 where id;

alter table public.cashback_defaults
  alter column small_bonus_bps set default 500,
  alter column medium_bonus_bps set default 1000,
  alter column big_bonus_bps set default 1000;
