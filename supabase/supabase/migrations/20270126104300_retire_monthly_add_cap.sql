-- MESITA-6315: the free add's monthly cap is retired (Pato, 2026-12-07,
-- after MESITA-6309 retired the daily limit). No Edge Function reads the key
-- or writes the month slot any more: the stored key leaves the Creation
-- config, and the month-slot rows leave place_creation_attempts (the preview
-- meter's own rows, caller consumer-places-suggest, stay).

update public.app_config
   set enrichment_config = enrichment_config - 'enrichConsumerCreatesPerMonth'
 where enrichment_config ? 'enrichConsumerCreatesPerMonth';

delete from public.place_creation_attempts where caller = 'consumer-place-create-month';
