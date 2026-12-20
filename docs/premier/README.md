# Premier

Premier is the one paid mark a place can carry, and the one plan: a place is Free (Standard) or **Mesita Premier**, US$200 a year, bought from Mesita in US dollars on Mesita's own Stripe account (the price is a live setting, [Stripe catalog](../pricing/stripe-catalog.md)). Pro became Premier (tier 1); Max is retired and no door sells it. A Premier place fills the paid ad slots of Home and the Map first ("Shows up higher") and carries a small **Premier** label for guests. Premier only changes the order places show in and never verifies a place. Mesita gives no Premier away: the mark comes only from a paid year.

**It is sold two ways** (Pato, 2026-12-19, MESITA-7478). In the guest app (the phone and mesita.ai) it is a **one-time year**: one payment that never renews. In Mesita Business the owner buys a **subscription**: the same price, charged every year until the owner turns renewal off.

The mental model is one number per place, `places.premier_tier` (0 Free, 1 Premier, 2 the retired Max, kept only while old Max days run), with one writer, `place_premier_recompute`, which reads the **paid days** (rows in `place_manual_premier`). A one-time purchase adds a year of days; so does every paid invoice of a subscription. Nothing else grants a level. Who may buy a one-time year: anyone, for any place, claimed or not (MESITA-6931), in the guest app's Upgrade page, the add-a-place checkout and, with no sign-in, the place's Upgrade page on mesita.ai (MESITA-6904). Who may subscribe: the place's owner, in Mesita Business › Premier.

One feature flag decides what is sold: `genesis_premier_plans`, on in production (read 2026-12-19). Off, every guest door sells a one-time year at the full price and Business sells nothing. On (today), the one-time years gain queued renewals and the owner subscribes in Business. It does not gate the add-a-place checkout, which always sells the place alone or with a year of Premier. Prices and the Stripe catalog are in [Pricing](../pricing/README.md); how the tier moves the ranking is in [Discovery](../discovery/README.md).

## Topics

- [What Premier is](overview.md)
- [One-time purchases](purchases.md)
- [The Upgrade page](upgrade-page.md)
- [Premier at add](at-add.md)
- [Premier subscriptions](subscriptions.md)
- [Upgrade through the claim](upgrade-via-claim.md)
