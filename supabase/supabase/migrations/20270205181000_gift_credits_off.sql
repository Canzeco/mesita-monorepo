-- GIFT CREDITS IS OFF AGAIN (MESITA-7278). Pato, 2026-12-17: "Turn it off for
-- now": live sending waits on the lawyer (MESITA-3274). sendingOn() reads
-- money_config.sending_live. Every other stored key stays.
update public.app_config
   set money_config = coalesce(money_config, '{}'::jsonb) || '{"sending_live": false}'::jsonb
 where id = 1;
