# Capabilities

A capability is a whole product of Mesita that the admin console can hide everywhere with one switch (Pato, 2026-12-22, MESITA-7700: "they are hidden, not deleted"). There are five, **Reservations**, **Payments**, **Card**, **Premier** and **Rewards**, on the admin console's **Capabilities** page (`/capabilities`), the row under Account at the top of the rail. A switch is for all of Mesita, never for one place, with one exception that is Pato's (2026-12-22, MESITA-7731): Rewards has a list of [test places](#rewards-test-places). Off, the back end keeps doing everything it does today (Pato: "everything keeps running, you only hide it in the UI"). On brings every screen back as it was.

**The rule:** a switch that is off hides what **starts something new** and keeps what a person **already holds** (Pato, 2026-12-22, MESITA-7724). A booked table, an open bill, a bid in flight, a receipt and a friend's gift all stay reachable; their buttons that would start another do not.

## Where the switches live

- **The store.** `app_config.capabilities_config`, a JSON column on the one `app_config` row, with five boolean keys: `reservations`, `payments`, `card`, `premier`, `rewards`. A key that was never saved reads its default: Reservations, Payments and Premier **on**, Card and Rewards **off**. A failed read answers the defaults too, so a database hiccup never hides a product. The Rewards test places are a sixth key, a list. Production's column is empty: no switch has ever been off there (last seen 2026-12-22).
- **The names and defaults.** `packages/place-profile/src/capabilities.ts` is the one source. `deno task sync-shared` writes its two copies, `_shared/core/capability-names.ts` for the functions and `generated/shared/capabilities.ts` for the phone; the guest web imports the package. Three lists are kept by hand beside it: `PAGE_CAPABILITY` (below), the admin page's `apps/web-admin/src/app/(app)/capabilities/catalog.ts`, and the Business phone's identity schema in `access/api.ts`.
- **The reader.** `_shared/core/capabilities.ts`: `readCapabilities(admin)` answers the five states, `capabilityRefusal(admin, name)` a door's refusal, `readSwitches(admin)` the states and the test places in one read, null when it failed. The server caches nothing.
- **The page.** One box, five switches in that order, one Save, FAQs last. It is the `capabilities` section of `admin-config-get` and `admin-config-update` ([Settings](configurations.md)): a save sends only the switches that moved, with the stamp the page loaded, and a 409 `config_conflict` writes nothing. Save asks once, naming each product that goes off or comes back.
- **Not a feature flag.** A [feature flag](../operations/feature-flags.md) is off when missing and changes only by a migration; it ships unfinished work dark. A capability is a finished product an operator switches from the console. The `bids` flag still exists: Bid Credits needs both it and Payments.

## The back end keeps running

No score, scheduled job, webhook, balance, debt, payout or clock reads a capability. A reservation already booked is called, confirmed, changed and cancelled as always; money in flight settles; a paid Premier year keeps counting down **and keeps its Discovery benefit** while Premier is hidden (Pato: "do not turn the benefit off").

**The one exception** (a `decision:` on MESITA-7700, not Pato's words): the Edge Functions that **start** something new refuse while their switch is off, because an older phone build still draws the button. Each asks `capabilityRefusal` before any product work and answers **404** `{ ok: false, code: "not_available", capability, error }`. The doors, pinned by `_shared/core/capabilities-doors.test.ts`:

| Capability | Doors that refuse |
| --- | --- |
| Reservations | `consumer-reservation-create` |
| Payments | `consumer-voucher-buy`, `consumer-bid-send`, `consumer-gift-send`, `consumer-pay-code-get` (a new code only), `service-sign-in` (by a scanned code), `service-bill-open`, `business-payment-onboarding-start` |
| Premier | `business-premier-start`, `consumer-premier-refill-start`, `consumer-premier-upgrade-start`, `consumer-premier-anonymous-start` |
| Card | none: nothing is built |
| Rewards | `consumer-reward-join`, `business-rewards-get`, `business-rewards-save`, `business-rewards-members-list`, asked for the place at hand. `consumer-reward-card-get` and `service-reward-scan` still answer a guest who holds a card, and count nothing; `service-reward-redeem` and `consumer-reward-leave` always work ([Rewards: the doors](../rewards/doors.md)) |

Every other function answers as always: a bid's cancel and a place's answer to it, a bill's send and close, cash received, a reservation's change, cancel and confirm, every Stripe webhook and every scheduled job.

**Memo.** While Reservations is off Memo is told no new table can be booked, and its booking tool refuses if it tries anyway. It still speaks of a table the guest already has.

## How the apps learn it, and how late

Clients never read the column. The reads they already call carry the answer:

| Read | Who | Seen after a save |
| --- | --- | --- |
| `consumer-profile-get`, `capabilities` | The guest phone app | At the next profile read: opening the app, coming back to it after 30 seconds, or at once when a door refuses |
| `business-identity-get`, `capabilities` | The Business apps | The web, at the next page; the phone, as above |
| `consumer-place-get`, `place.capabilities` | A place's page | At the next read of the place |
| `consumer-places-list`, `capabilities` at the top | Home, Map, Search | At the next read of the list |
| `public-capabilities-get` | mesita.ai pages that read no place: Pricing, and links into the app | Up to a minute and a half |

- The place reads also answer the place as one without the product: Reservations off, `reservations_enabled` and `reservable` are false; Payments off, `money` is null and `bids` false; Premier off, `boost_tier` is 0 and `can_upgrade` false; list rows carry no offers, percent or tier (`withVouchersUpTo`, `_shared/business/payments-list-row.ts`). These blanks change what a screen is told, never the ranking or anything stored.
- **A refusal is heard.** When a door answers `not_available` with a known `capability`, the phone says so in the guest's language and reads its switches again, once, so the button goes. A `not_available` with no `capability` is another feature's own refusal.
- **A phone opened cold** draws the profile it saved, up to a day old, until the new read lands. The doors refuse meanwhile.
- **No answer draws the defaults:** an older server, a failed read, or, on mesita.ai, no answer within 1.5 seconds (logged as `[site-capabilities]`).

## What each switch hides, and what stays

**Reservations.** Hidden: every Reserve and Book again button, the reserve pages (phone: Home; mesita.ai: not found), Activity › Reservations and the reservations box on Profile. **Stays:** a table already booked, on its card, its place, Me › Reservations, its ticket with change and cancel, its notices, and the guest's calendars.

**Payments.** Hidden for guests: the Pay tab; Buy, Bid and Gift Credits; a new Pay Bill code; saved cards; the percent pills and bonus buttons; the "bids are open" notice. For places: the Payments and Bids pages and the money pages of Activity. The Service page opens no bill and says payments are off. **Stays:**

- An open bill, to its end, with a card added for it if need be; a bid in flight, with Cancel; every ticket, receipt and refund a link or a notice opens; a friend's gift, which can still be taken, and a sent one, which can be shared or taken back.
- Me shows Tickets only while a bill or a bid is in flight, and one line that opens nothing with the credits the guest holds. Nowhere else shows credits: a held table can be used while Reservations is off, held credits cannot be spent while Payments is. They never expire.
- A payment already taken lands, and a place is still paid.
- Referrals earn from Payments, so they follow it when they reopen ([Referrals](../referrals/README.md)).

**Premier.** Hidden: the Premier page in the Business app, the Upgrade pages, every seal and mention, the Claim tile on a place, and on mesita.ai's Pricing the Premier price, how it works and who pays. **Stays:** claiming a place, in its ⋯ menu, a paid year's Discovery slot and factor ([Signals](../discovery/signals.md#the-premier-factor)), its days counting down, and the page a payment comes back to from Stripe.

**Card.** Nothing exists. Card, the place's own Mesita card, is designed and not built. Default off.

**Rewards.** Hidden: getting a card, and the owner's page. **Stays:** a full card, which is owed, with its QR, its scan and Given; a part-filled card, with its count and no QR; leaving. No screen draws it yet. Default off.

## Rewards test places

`rewards_test_places`, beside the switches in `capabilities_config`, is a list of at most 20 place ids where Rewards works **while its switch is off** (Pato, 2026-12-22). It only ever opens Rewards: with the switch on, the list changes nothing. `rewardsOn(switches, placeId)` in `_shared/core/capabilities.ts` is its one reader. An entry that is not a place id opens nothing and is logged.

It is saved with the page's section: sent, it replaces the list whole; not sent, the stored one stays, so an older tab that saves a switch keeps it. Only the admin's read carries it, never a guest's or an owner's. The page does not draw it yet: until it does, the list is set through `admin-config-update`.

It is how Rewards is tried on real phones first, on Mesita's own test place and then a few pilot places, before the switch opens it to everyone. To end a pilot: tell the place and its members, leave the place on the list for 30 days, then take it off. Full cards stay owed.

**Pages that describe Mesita** (About, For Businesses, Investors, the terms) keep their words under every switch: they say what Mesita is, not what is on sale today. Pricing is the exception, because it is a price list.

## How a Business page gets its switch

One list, `PAGE_CAPABILITY` in `apps/web-business/src/lib/page-capability.ts`, names the capability of **every** page of a place, or null for none; the phone's Business app gets a copy from `deno task sync-shared`. A page missing from it does not compile, on either app (MESITA-7723). Three things read it, always through `tabOn`: the menu rows, Activity's sub-pages, and the address. On the web each page calls `requireTab("<page>")` and answers 404 while its switch is off; on the phone the place frame sends the address to the place's first page. No menu reads a switch by itself. The list cannot tell a wrong null from a right one.

> **When Card or Rewards is built:** its page is added to `PLACE_TABS` on both apps and to `PAGE_CAPABILITY` with `card` or `rewards`; its row is `row("<page>")` in the marked slot of `BusinessShell.tsx` and `access/menu.ts`; its web page calls `requireTab`. A function that starts something new asks `capabilityRefusal(admin, "<name>")` first and is added to the door list in `capabilities-doors.test.ts`. Rewards already has its eight doors, which ask per place through `_shared/rewards/gate.ts`.

## Not the same as a pause

Pause buying ([Pricing](money-and-notifications.md)) and Stop all calls (Reservations) hold one action back and keep the product on screen. A capability removes the product from every screen.

## Turning one off, and back on

1. Read what stays, above, and tell support: guests with a table, a bill or credits will ask.
2. Save on `/capabilities`. The dialog names what goes.
3. Check, after two minutes: **Reservations**, a place on mesita.ai has no Reserve and `/reserve/x` is not found; **Payments**, no bonus button on a place and `/wallet` is not found; **Premier**, Pricing has no Premier row. On a phone, close and open the app.
4. To undo, save it on again and repeat the check. Nothing has to be repaired: nothing was deleted.

## How to look at an off state

No switch is turned off in production to look at one. In a scratch folder, never committed:

- **Guest web.** Build `apps/web-landing` once for its styles. In a Vitest file with its own config, mock `@/lib/use-capabilities` and `@/lib/supabase/server` to answer the state wanted, turn the page or component into HTML with `renderToStaticMarkup`, link the built CSS, and photograph it with `chrome-headless-shell` at 1440 and phone width. Real places come from `consumer-places-list` and `consumer-place-get`, which need no account.
- **Phone.** In a temporary Jest file, mock `useCapabilities` and `expo-router`'s `Redirect` and `Stack`, then read each layout's and screen's text per state.

A tree says what is on a screen, not how it looks: the layout of an off state on a real phone is unseen until a switch is really off. What Memo writes in its own words while Reservations is off is steered and has not been checked against the live model; that it books nothing is enforced.
