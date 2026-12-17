-- MESITA-7218: gift credits are immediate. Pato, 2026-12-17: "Todo es
-- inmediato, quitalo de los 90 dias".
--
--   · Sets money_config.gift_dispute_window_days to 0 on the one app_config
--     row. wallet_send_credit read 90 while it was unset and held back what
--     the sender bought in that time, bonus included; at 0 nothing is held
--     back, so all spendable credit can be gifted.
--   · Every other money setting is left as stored. Live sending still waits
--     for sending_live.
--
-- THE WAIT AGAIN: set the number of days in a new migration.

update public.app_config
   set money_config = coalesce(money_config, '{}'::jsonb) || '{"gift_dispute_window_days": 0}'::jsonb
 where id = 1
   and (money_config -> 'gift_dispute_window_days') is distinct from '0'::jsonb;
