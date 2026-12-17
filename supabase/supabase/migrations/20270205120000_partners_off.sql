-- MESITA-7215: Referrals off. Pato, 2026-12-17: "Vamos a quitar referidos,
-- totalmente ... lo vamos a correr manualmente eso". Referrals is not in the
-- MVP; the screens hide it too (REFERRALS_OPEN in the phone app and on
-- mesita.ai).
--
--   · Sets feature_flags.genesis_partners to the boolean false on the one
--     app_config row. Every other flag is left as stored.
--   · Off, every partner function answers 404 not_available, the checkouts
--     show no code field and no commission is recorded. On 2026-12-17 there
--     were no codes and no commissions, so nobody is owed anything.
--
-- BACK ON: set the key to true in a new migration, and REFERRALS_OPEN to true.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"genesis_partners": false}'::jsonb
 where id = 1
   and (feature_flags -> 'genesis_partners') is distinct from 'false'::jsonb;
