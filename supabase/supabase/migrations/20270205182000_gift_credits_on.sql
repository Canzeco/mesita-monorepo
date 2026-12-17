-- GIFT CREDITS IS ON (MESITA-7280). Pato, 2026-12-17: gift credits must be on,
-- with the lawyer's answers (MESITA-3274) still open. sendingOn() reads
-- money_config.sending_live. Every other stored key stays.
update public.app_config
   set money_config = coalesce(money_config, '{}'::jsonb) || '{"sending_live": true}'::jsonb
 where id = 1;
