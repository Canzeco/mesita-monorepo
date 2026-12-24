# Docs

**How Mesita works, one folder per system.** Each folder explains one system a person would name: what it is, how it behaves, its states and flows, and where its code lives. Docs explain; the binding law is 📜 [Rules](../rules/README.md), and **on any conflict Rules win**. Where a Doc and shipped code disagree, the code is the fact and the Doc is rewritten (KADLC in `rules/lifecycle.md`); where code and Rules §2 disagree, the code is the bug. Agents rewrite the Docs a change touches in the same PR. The tree stays two levels, `docs/<folder>/<topic>.md`, each folder's `README.md` its index, every file under 2,000 words. Live tunables are never copied here: a console-configured value is documented by the console. The list of folders is `DOCS_DOMAINS` in `scripts/sync-rules.ts`; Pato owns it and it grows when a new system appears.

The lifecycle of a place, a reservation, a visit, a voucher, a bid and a referral, one picture each, is in [Diagrams](diagrams/README.md), beside the map of who holds which Stripe account and how money moves. The systems Mesita does not offer today, and how each could come back, are in [Future](future/README.md).

## People and apps

- [Consumers](consumers/README.md): the guest account, member number, Plan, Me, Instagram, data and privacy.
- [Sign-in](sign-in/README.md): Apple, Google or a phone code, onboarding, the text message.
- [Managers](managers/README.md): the owner and editors who run a place, invites, handing it over.
- [Verifications](verifications/README.md): how an owner proves a place is theirs; Admin › Verifications.
- [Admins](admins/README.md): the admin console, page by page.
- [Business app](business-app/README.md): Mesita Business, how an owner finds, adds and runs a place.
- [Mobile app](mobile-app/README.md): how the phone app is built: stack, routing, data, builds, stores.
- [Guest web](guest-web/README.md): mesita.ai, the landing and the browse-only guest web.
- [Links](links/README.md): every link Mesita shares, and what it does with the app and without it.
- [Languages](languages/README.md): the translation system: English and Mexican Spanish, the catalogs, the glossary, syncing and checks.

## Places

- [Places](places/README.md): the place profile, who edits each field, place states, the data model.
- [Families](families/README.md): Google categories, the twenty-five Mesita Families, the vocabularies.
- [Creation](creation/README.md): how a place enters Mesita.
- [Enrichment](enrichment/README.md): the ladder that fills a profile, its machine, sources and models.
- [Updation](updation/README.md): how a place stays current: Fast Update and Deep Update.
- [Edition](edition/README.md): the rules a hand edit must pass: the safety checks on uploaded photos and typed text, and the caps on a place's and a guest's profile, with every hand edit's rules listed.

## Finding a place

- [Discovery](discovery/README.md): the model, signals, the feed table, the score, the Home feed, Admin Discovery.
- [Search](search/README.md): the Name pipeline.
- [Map](map/README.md): the Map, saved addresses and naming a point.
- [Chat agent](chat-agent/README.md): Memo, the chat that finds a place and proposes a table, its tools and the Deep pipeline.
- [Premier](premier/README.md): the one paid mark: purchases, subscriptions, renewals.
- [Social](social/README.md): likes and views, the feed, privacy levels.
- [Events](events/README.md): designed, not built.

## Reservations

- [Reservations](reservations/README.md): the guest's side, the Reserve page, the cap, the place's switch, the paths end to end.
- [Voice agent](voice-agent/README.md): the agents that phone places, and answer when a place calls.
- [Notifications](notifications/README.md): Me › Notifications and push.

## Money

- [Credits](credits/README.md): the ledger and its words, what the place sees, the open legal questions.
- [Vouchers](vouchers/README.md): Buy Credits.
- [Offers](offers/README.md): what a place puts on sale.
- [Bids](bids/README.md): Bid Credits.
- [Pay bill](pay-bill/README.md): paying the bill at the table, waiter-led.
- [Rewards](rewards/README.md): the free visits card a place gives its guests; being built, switched on since 2026-12-23.
- [Gifts](gifts/README.md): sending credit to a friend.
- [Balance limit](credit-lines/README.md): the Commerce account, the balance limit, capacity.
- [Stripe Connect](stripe-connect/README.md): how a place connects to Stripe.
- [Disputes and refunds](disputes-and-refunds/README.md): card disputes, and why Mesita makes no refunds.
- [Closure](closure/README.md): how a place stops.
- [Pricing](pricing/README.md): Mesita's fee, plans and prices, the Stripe catalog.
- [Referrals](referrals/README.md): the referral program (internally `partners`).
- [Tickets](tickets/README.md): one status per ticket, the catalog, the colours.

## Underneath

- [Functions](functions/README.md): Edge Functions: callers, how one serves, opens and deploys.
- [Realtime](realtime/README.md): live updates in every app.
- [Operations](operations/README.md): environments, rollback, security headers, vendors and secrets, what is gone.
- [Brand](brand/README.md): the theme law, colour, type and voice.
- [Design](design/README.md): the design maps and console kits.
- [Vocabulary](vocabulary/README.md): the house words. If a word is not there it is not a Mesita word.
