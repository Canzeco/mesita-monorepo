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
- [Saved locations](saved-locations.md): the `saved_locations` table and its Edge Functions, which no client calls; `consumer-geocode-reverse`

**D. The Deep pipeline and the Chat Agent**

- [The Deep pipeline and the Chat Agent](deep-pipeline-and-chat-agent.md)

**E. Premier (the one paid mark)**

Two flags, both off in production, decide what Premier sells. Today a door sells a one-time year of Pro or Max. `genesis_premier_plans` adds upgrades, renewals and the owner's purchase in the Business app; `premier_subscriptions` replaces the one-time years with a yearly Stripe subscription. The first two files describe what runs today; the rest describe the subscription model, built and dark.

- [Premier](premier.md): what it buys, what owners and guests read ("Promoted"), plans and prices, who may buy, the level
- [Premier purchases](premier-purchases.md): the one-time years: the days, upgrades, a purchase from open to granted, the guest's Edge Functions, Stripe
- [The Upgrade page](premier-upgrade-page.md): the guest app's door
- [The Stripe catalog and its test harness](stripe-catalog.md): Mesita Standard, Premier Pro and Max as Stripe Products and Prices made by Admin › Pricing's save, the webhook harness commands and the rows to read
- [Premier subscriptions](premier-subscriptions.md): `premier_subscriptions`, its statuses, `premier_active`, the doors and the error codes
- [Premier subscription events](premier-subscription-events.md): what each Stripe event does to a subscription row, the duplicate refund, the take-over, the payer's account close, the webhook contract and the cron net
- [Premier renewal control](premier-renewal-control.md): who turns renewal on or off, the owner's take-over from the period end, its refusals
- [A failed Premier renewal](premier-failed-renewal.md): the tier held through Stripe's retries, Standard after the last; who is told, once each
- [Premier renewal reminder](premier-renewal-reminder.md): seven days before a year renews, one Me › Notifications row and push; the daily cron
- [Premier subscription views](premier-subscription-views.md): the owner's subscription card, the payer's Me › Plan, Upgrade to Max and the Customer Portal
- [Premier at add](premier-at-add.md): the add-a-place checkout's Standard / Pro / Max step, the Business door, the adds alarm
- [Upgrade through the claim](premier-upgrade-via-claim.md): Upgrade starts the claim, the upgrade funnel and its steps, the funnels in Admin
- [Premier operator actions](premier-operator-actions.md): `admin-premier-ops`: resync a row from Stripe, release a stuck reservation, override a live row's tier until a date

**F. Admin Discovery**

- [Admin Discovery](admin-discovery.md): the one page, its seven cards, saving, the config blob

**G. Known limits**

- [Known limits](known-limits.md)
- [Retired](retired.md)
