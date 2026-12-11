-- MESITA-6652 (Pato, 2026-12-10: "Yes, ship 20%"): the Medium voucher's bonus
-- goes from +15% to +20%, so the package reads Small +10%, Medium +20%,
-- Big +50%. A bid's bonus floor is 20% (bid_config.floor_bps), so no fixed
-- voucher sits above the least a bid can pay.
-- Only the package row and its seed move: a stored purchase keeps the bonus
-- it was bought with. A row an admin already moved off the old seed is left
-- as saved.

update public.cashback_defaults
   set medium_bonus_bps = 2000, updated_at = now(), updated_by = 'MESITA-6652'
 where id and medium_bonus_bps = 1500;

alter table public.cashback_defaults
  alter column medium_bonus_bps set default 2000;
