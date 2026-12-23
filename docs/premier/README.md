# Premier

Premier is the one paid mark a place can carry, and the one plan: a place is Free (Standard) or **Mesita Premier**, US$200 a year ("US$16.67 a month, charged yearly"), bought from Mesita a year at a time, in US dollars, on Mesita's own Stripe account, as a one-time payment that never renews by itself (the price is a live setting, [Stripe catalog](../pricing/stripe-catalog.md)). Pro became Premier (tier 1); Max is retired and no door sells it. A Premier place fills the paid ad slots of Home and the Map first ("Shows up higher") and carries a small **Premier** label for guests. Premier only changes the order places show in and never verifies a place. Mesita gives no Premier away: the mark comes only from a paid plan.

The mental model is one number per place, `places.premier_tier` (0 Free, 1 Premier, 2 the retired Max, kept only while old Max days run), with one writer, `place_premier_recompute`, which reads the **one-time years** (rows of bought days in `place_manual_premier`). Who may buy: anyone, for any place, claimed or not (MESITA-6931). The doors are the guest app's Upgrade page, Mesita Business › Premier, the add-a-place checkout and, with no sign-in, the place's Upgrade page on mesita.ai (MESITA-6904).

One feature flag decides what is sold: `genesis_premier_plans`, on in production (read 2026-12-17). Off, every door sells a one-time year at the full price. On (today), the one-time years gain upgrades for the difference, queued renewals and the owner's purchase in the Business app. It does not gate the add-a-place checkout, which always sells the place alone or with a year of Premier. The yearly subscription that was built behind the `premier_subscriptions` flag never sold; its code and schema are gone ([Premier subscriptions](subscriptions.md)). Prices and the Stripe catalog are in [Pricing](../pricing/README.md); how the tier moves the ranking is in [Discovery](../discovery/README.md).

## Topics

- [What Premier is](overview.md)
- [One-time purchases](purchases.md)
- [The Upgrade page](upgrade-page.md)
- [Premier at add](at-add.md)
- [Premier subscriptions](subscriptions.md)
- [Upgrade through the claim](upgrade-via-claim.md)

## Hidden by Capabilities

Admin › Capabilities › Premier off makes Premier stop existing on screen ([Capabilities](../admins/capabilities.md), MESITA-7700): no Premier page in the Business app, no Upgrade entry for guests, no seal or mention anywhere, no Premier price on mesita.ai's Pricing, and the four doors that sell it (`business-premier-start`, `consumer-premier-refill-start`, `consumer-premier-upgrade-start`, `consumer-premier-anonymous-start`) answer 404 `not_available`. A payment coming back from Stripe still says what became of it. Nothing else changes: a place that paid keeps its Discovery slot and factor, and its days keep counting down.
