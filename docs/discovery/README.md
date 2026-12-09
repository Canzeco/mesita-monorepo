# Discovery

**How a guest finds a place.** Discovery is **four Sources, four Pipelines (Name · Map · Catalog · Deep), three Signals, two Gates and one Factor (Premier)**. The model is code: `_shared/discovery/discovery-surface.ts`, with an admin twin that `discovery-surface.contract.test.ts` pins equal and `discovery-surface.test.ts` checks against the call sites. Name runs twice, for the guest's Search bar and for the Admin & Business search (admin Single Place › Find and Business › Places, one searchbar with the same caps; stored keys `name` and `name.admin`). Surface law: [Rules](../../rules/README.md) §2, detailed on [Apps](../apps/README.md). The catalog: [Atlas](../atlas/README.md) + [Create · Enrich · Edit](../create-enrich-edit/README.md).

## Topics

**A. The model**

- [The model](the-model.md): sources, pipelines, gates, the twenty-five families, always-on rules
- [Signals and the Premier factor](signals.md): Description, Proximity, Google (with Stars and Foursquare), the one factor

**B. The Name pipeline**

- [The Name pipeline](name-pipeline.md)

**C. The Map and Catalog pipelines**

- [Lanes and feeds](lanes-and-feeds.md): the eight lanes, their defaults and bounds, Organic and Inorganic, the three feeds, the weave
- [The score](the-score.md): the one formula, Timing and the Rush table, review growth, Foursquare data, the Scores card and score overlay
- [The Home feed](home-feed.md): `consumer-catalog-list`, the default location, fills, a new feed on every reload, Chat's read
- [The Map](the-map.md): `consumer-places-list`, the screen radius, `map_rank_lanes`, pins and dots, reloads
- [Saved locations](saved-locations.md): Home's pins, `saved_locations`, the Location screen, `consumer-geocode-reverse`

**D. The Deep pipeline and the Chat Agent**

- [The Deep pipeline and the Chat Agent](deep-pipeline-and-chat-agent.md)

**E. Premier (the one paid mark)**

- [Premier](premier.md): what it buys, what owners and guests read ("Promoted"), plans and prices, who may buy, the level
- [Premier purchases](premier-purchases.md): the days, upgrades, a purchase from open to granted, the guest's Edge Functions, Stripe
- [Premier subscriptions](premier-subscriptions.md): the yearly Stripe subscription coming in; `premier_subscriptions`, its statuses, `premier_active`, the doors and the error codes
- [Premier subscription events](premier-subscription-events.md): what each Stripe event does to a subscription row, the duplicate refund, the take-over, the payer's account close, the webhook contract and the cron net
- [Premier renewal control](premier-renewal-control.md): who turns renewal on or off (the payer before a claim, the owner after; never a guest's card back on), the owner's take-over from the period end, its refusals
- [A failed Premier renewal](premier-failed-renewal.md): the tier held through Stripe's retries, Standard after the last; the payer's push and row, the owner's email outbox, once each
- [Premier renewal reminder](premier-renewal-reminder.md): seven days before a year renews, one Me › Notifications row and push to the payer before a claim or the owner after; the daily cron, the never-twice row
- [Premier subscription views](premier-subscription-views.md): the owner's subscription card, the payer's Me › Plan, Upgrade to Max and the Customer Portal; their toggles call the renewal-control doors
- [Premier at add](premier-at-add.md): the add-a-place checkout's Standard / Pro / Max step; Pro or Max as one subscription Checkout, the place then its `premier_subscriptions` row, refunds that cancel first
- [Upgrade through the claim](premier-upgrade-via-claim.md): only the verified owner changes a tier; Upgrade starts the claim, the upgrade funnel and its steps
- [Premier operator actions](premier-operator-actions.md): `admin-premier-ops`, resync a row from Stripe, release a stuck reservation, override a live row's tier until a date, each audited
- [The Upgrade page](premier-upgrade-page.md): the guest app's door
- [The Stripe catalog and its test harness](stripe-catalog.md): Mesita Standard, Premier Pro and Max as Stripe Products and Prices made by Admin › Pricing's save, the stored Price a Checkout charges, the webhook harness commands and the rows to read

**F. Admin Discovery**

- [Admin Discovery](admin-discovery.md): the one page, its seven cards, saving, the config blob

**G. Known limits**

- [Known limits](known-limits.md)
- [Retired](retired.md)
