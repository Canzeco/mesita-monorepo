-- GIFT CREDITS IS ON (MESITA-7257). Pato, 2026-12-17: "enable credits". A guest
-- can send spendable credit to a friend in live mode: sendingOn() reads
-- money_config.sending_live. Every other stored key stays. To close it again,
-- set the key to false.
update public.app_config
   set money_config = coalesce(money_config, '{}'::jsonb) || '{"sending_live": true}'::jsonb
 where id = 1;
