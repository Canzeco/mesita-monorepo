# Premier

Premier is the one paid mark a place can carry. A place is Free (Standard), **Mesita Pro** or **Mesita Max**; Pro and Max are bought from Mesita, a year at a time, in US dollars, on Mesita's own Stripe account. A Pro or Max place fills the paid ad slots of Home and the Map first (Pro "Shows up higher", Max "Shows up highest") and carries a small **Promoted** label for guests. Premier never lifts a place past the discovery quality floors and never verifies it. Mesita gives no Premier away: the mark comes only from a paid plan.

The mental model is one number per place, `places.premier_tier` (0 Free, 1 Pro, 2 Max), with one writer, `place_premier_recompute`. It reads two sources: **one-time years** (rows of bought days in `place_manual_premier`) and **subscriptions** (one yearly Stripe subscription per place in `premier_subscriptions`). Who may buy: any signed-in guest while nobody owns the place (a "sponsor"), only its verified owner once it is claimed. The doors are the guest app's Upgrade page, Mesita Business › Premier and the add-a-place checkout.

Two feature flags decide what is sold, and both are off in production. **Both off** (today): every door sells a one-time year at the full price and nothing renews. **`genesis_premier_plans` on**: the one-time years gain upgrades for the difference, queued renewals, the owner's purchase in the Business app and the add-a-place bundles. **`premier_subscriptions` on**: the doors sell a yearly subscription instead, only the verified owner buys, and the renewal toggles, the take-over, the reminders, the failed-renewal notices and the operator tools come alive. Everything subscription-shaped in this folder is built and dark. Prices and the Stripe catalog are in [Pricing](../pricing/README.md); how the tier moves the ranking is in [Discovery](../discovery/README.md).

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
