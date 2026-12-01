-- MESITA-5326 — adding a new place costs US$10 (Pato, 2026-11-30: "Upgrade
-- cost to add a place to $10 USD"). Was US$1 (MESITA-5180). The price is the
-- Admin › Configurations › Creation setting enrichConsumerCreatePriceCents;
-- the Add sheet and the Stripe Checkout both read it from the server.
-- Checkouts already open keep the amount on their own row.
update public.app_config
   set enrichment_config = enrichment_config
         || jsonb_build_object('enrichConsumerCreatePriceCents', 1000)
 where id = 1
   and jsonb_typeof(enrichment_config) = 'object';
