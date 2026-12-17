# Premier

Premier is the one paid mark a place can carry, and the one plan: a place is Free (Standard) or **Mesita Premier**, US$200 a year ("US$16.67 a month, charged yearly"), bought from Mesita a year at a time, in US dollars, on Mesita's own Stripe account, as a one-time payment that never renews by itself (the price is a live setting, [Stripe catalog](../pricing/stripe-catalog.md)). Pro became Premier (tier 1); Max is retired and no door sells it. A Premier place fills the paid ad slots of Home and the Map first ("Shows up higher") and carries a small **Premier** label for guests. Premier never lifts a place past the discovery quality floors and never verifies it. Mesita gives no Premier away: the mark comes only from a paid plan.

The mental model is one number per place, `places.premier_tier` (0 Free, 1 Premier, 2 the retired Max, kept only while old Max days run), with one writer, `place_premier_recompute`. It reads two sources: **one-time years** (rows of bought days in `place_manual_premier`) and **subscriptions** (one yearly Stripe subscription per place in `premier_subscriptions`). Who may buy: anyone, for any place, claimed or not (MESITA-6931); with `premier_subscriptions` on, only the verified owner. The doors are the guest app's Upgrade page, Mesita Business › Premier, the add-a-place checkout and, with no sign-in, the place's Upgrade page on mesita.ai (MESITA-6904).

Two feature flags decide what is sold. In production `genesis_premier_plans` is on and `premier_subscriptions` is off (read 2026-12-17). **Both off**: every door sells a one-time year at the full price and nothing renews. **`genesis_premier_plans` on** (today): the one-time years gain upgrades for the difference, queued renewals and the owner's purchase in the Business app. Neither flag gates the add-a-place checkout, which always sells the place alone or with a year of Premier. **`premier_subscriptions` on**: the doors sell a yearly subscription instead, only the verified owner buys, and the renewal toggles, the take-over, the reminders, the failed-renewal notices and the operator tools come alive. Everything subscription-shaped in this folder is built and dark, and contradicts the one-time rule of 2026-12-11: it is never turned on, and its removal is part of MESITA-6696. Prices and the Stripe catalog are in [Pricing](../pricing/README.md); how the tier moves the ranking is in [Discovery](../discovery/README.md).

## Topics

- [What Premier is](overview.md)
- [One-time purchases](purchases.md)
- [The Upgrade page](upgrade-page.md)
- [Premier at add](at-add.md)
- [Premier subscriptions](subscriptions.md)
- [Upgrade through the claim](upgrade-via-claim.md)
- [Subscription events](subscription-events.md)
- [The sync net](sync-net.md)
- [Renewal control](renewal-control.md)
- [Take over billing](take-over.md)
- [A failed renewal](failed-renewal.md)
- [The renewal reminder](renewal-reminder.md)
- [Subscription views](subscription-views.md)
- [Operator actions](operator-actions.md)
