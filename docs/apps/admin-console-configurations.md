# B.3 Configurations

The Configurations group of the admin console. The list of pages is code (`CONFIGURATIONS_NAV` in `apps/web-admin/src/components/Sidebar.tsx`), and each page documents its own settings; this page does not copy their values. A Configurations page shows settings only, never a log, feed or event list: those live on Logs. The Money card of Offers and the Notifications page are [B.5](admin-console-money-and-notifications.md); the rest of the console is [B. The admin console](admin-console.md).

## The pages

The live settings, one page each:

- **Models** (`/models-config`): which model each subsystem thinks with.
- **Atlas** (`/families`): the Mesita families, Google's categories and every tag.
- **Creation** (`/enricher-config/creation`). Its Create chip reads "Low cost · three Google calls and one prompt"; its copy and FAQ name the guest surfaces Home, Search and a place link; every control is locked while saving or when the settings failed to load.
- **Updation** (`/enricher-config/uprich`): Fast Update, Deep Update and Deep Enrich on one page, when each runs and what it touches. It shows only the prompts the backend ships (no category or family prompt), and the console neither loads nor saves `gatherReviews` (the Edge Function still accepts the field).
- **Discovery** (`/filters-config`): see below.
- **Reservations** (`/reservations-config`): the reservation voice agents and their calls, through the reservations section of `admin-config-get` and `admin-config-update`. A save that turns Production on or resumes stopped calls first opens a confirm naming each change. The call cost card rounds the average call length before splitting it into minutes and seconds and reads "Invoice price" when the plan is unknown. The FAQ names the three call modes: Test number, Guest's phone and Production.
- **Offers** (`/payments-config`): the editable money and offers settings: the Money card ([B.5](admin-console-money-and-notifications.md)), the package card, Checkout copy, Money issues, and a notice linking to Pricing. `/payments-config/credits-limit` redirects to Credit Lines' All places tab.
- **Pricing** (`/pricing`): see below.

## Discovery

One page, no subpages: a pinned jump row, the page's one "Config last saved" line, then seven cards in this order, then the FAQs. The full card list is Docs › Discovery › [Admin Discovery](../discovery/admin-discovery.md).

- **Score overlay**: Home's score numbers on each photo (`general.showScores`).
- **Lanes**: one row per lane, eight rows: Nearby, Nearby Premier, Popular, Popular Premier, Map, Map Premier, Pay, Credits. Each has its batch size, Half distance, and the Distance, Timing, Google, Stars, Foursquare, Premier and Offers exponents (`params.recipes`). An organic lane locks its Premier exponent at 0, and Pay and Credits read only their batch size.
- **Timing periods**: read only, no Save.
- **Feeds**: how a feed weaves its two lanes, the ads gap and Home's Temperature (`params.mix`), plus its Map section's most pins and most marks shown.
- **Map**: when the Search map reloads: seconds at rest and the least move, as a share of the screen.
- **Search bars**: the Guest Search bar (wait before searching, Autocomplete and Text Search rows, Show Locations, Minimum Google and the Popularity root) and the Admin & Business search, one Save for both.
- **Social**: Home › Social's length and how a place's likes are ranked for the Home preview (`social`).

Each card saves only its own slices (`BOX_SLICES` in `PipelineBoxes.tsx`), so two cards cannot overwrite each other. A card's Save must carry the time the page loaded the settings, `expectedUpdatedAt`: with none, or after anyone saved any setting since, the server answers 409 `config_conflict`, the card shows "Config changed, reload" and nothing is written. When the stamp moved but the card's own settings still read as it loaded them, as after a save of another card, the card saves on the fresh stamp instead; a card's save also hands what was stored to the other cards, so Feeds shows the batch sizes Lanes just saved. A stamp that is not an ISO timestamp answers 400.

## Pricing

Every price on the platform, set by hand, in eight boxes:

- **Small**, **Medium** and **Big voucher** (Medium is off sale since MESITA-6667 and sells nowhere; its box stays because the row's ladder Small ≤ Medium ≤ Big still holds): a table of the selling currencies (MXN, USD, CAD) with the price, the bonus it buys and what the guest gets, and one bonus percent field. The bonus amount is worked out from the percent, and every place sells the same vouchers, switching each on or off.
- **Mesita's fee**: 0% on Buy Credits and Pay Bill, 10% on an accepted bid, on the price only, never the bonus, shown locked; nobody can change it (Docs › Credits, §7).
- **Price to add a place**, **Premier Pro** and **Premier Max**: one US$ price each, the same in every country: one box, one number. A save that gives a country its own price is refused 400 `price_key_not_default`, and the table's CHECK `platform_prices_one_price_check` refuses it too. Premier Pro must cost less than Premier Max, judged against the other box's saved price and again on the server. Each save first makes the price a Stripe Price in `STRIPE_MODE`'s universe and stores its id; each box shows the Price it charges, and a box with none for its amount enables Save for the same number (Docs › Discovery › [The Stripe catalog](../discovery/stripe-catalog.md)).
- **Credit line sizes**: read-only, set in code.

Each box saves only itself through `admin-pricing-save` after a confirm that lists every changed number as was → now; `admin-pricing-get` seeds the page. A box's save carries its section's stamp, and a stale or missing one answers 409 `config_conflict`, "changed since this page loaded, reload". The bonus lands 3 hours after purchase, a code constant not on the page (Docs › Credits › Buy credits and Mesita's fee).

Under the boxes:

- **Places added per week**: the add funnel's last eight weeks counted from `funnel_events` on each load, the baseline paid adds are judged against (Docs › Create · Enrich · Edit › The add funnel).
- **Add and upgrade funnels** (`admin-pricing-funnel`, read-only): of the add and upgrade flows started in the last 30 days, how many reached each step; the upgrades waiting at the claim; and the error-coded Stripe webhook events, each with a Resync row button (Docs › Discovery › [Upgrade through the claim](../discovery/premier-upgrade-via-claim.md#in-admin)).
- **Premier subscriptions**: a place id (or none, the newest rows) lists its Premier subscription rows; each row offers Resync, Release (a stuck reservation) and Override (a live row's tier until a date), the last two behind a confirm with a note, all through `admin-premier-ops` and each in the admin audit log (Docs › Discovery › [Premier operator actions](../discovery/premier-operator-actions.md)).

## On Offers

- **Checkout copy** is a card on Offers (`/payments-config`, `CheckoutCopyCard.tsx`, actions in `checkout-copy.ts`) that edits the `checkout_copy` section: the no-refund statement, the invoice line, the owner's refund line and the no-refund line for places, each in English and Spanish (eight boxes). It reads through `admin-config-get` on the page's server render (the stored lines, or the defaults when nothing is stored) and saves through `admin-config-update`. Each box shows its length against the server's bound (`n / 300`). Save sends only the boxes that changed, with the `updatedAt` the card loaded. A 400 shows the server's sentence under the box it names and saves nothing; the card holds no copy of the line rules. A 409 `config_conflict` writes nothing: the card says to reload, keeps what the admin typed, shows the fresh stored line in every untouched box and, beside a touched box whose stored line also moved, shows that line; it never re-sends by itself. Each line wears the status the card gives it, "Enforced" or "Not wired" (no screen prints it yet). What a line may hold is Docs › Credits, Checkout copy.
- **Money issues** is a card on Offers (`/payments-config#money-issues`, `MoneyIssuesCard.tsx`, actions in `money-issues-actions.ts`); there is no Money issues rail row, and `/money-issues` redirects to the card. The nightly money check first (any check that failed to run, then open findings, then the ones cleared in the last 7 days), then credit purchases, then bill payments, each row with Retry settle, Refund (only when paid) and Mark resolved, the three fixes Mesita keeps for errors. Every amount reads MX\$ or US\$. A "Test mode" chip shows when Stripe runs in test mode. The four functions behind it (`admin-money-issues-list`, `admin-settle-retry`, `admin-payment-refund`, `admin-money-issue-resolve`) are staff only. The rules live in Docs › Credits, "Money issues and the nightly check".

## FAQs

Every Configurations page (Models, Atlas, Creation, Updation, Discovery, Reservations, Offers) ends in an **FAQs** card (kit `FaqCard`; questions in each route's `faqs.tsx`), every question closed. Discovery's explains Google popularity: `((1 − w) × stars × reviews + w × recent) ^ Google exponent`, w = 0 under 7 days of review history, then 20% + 2% a day (34% at 7 days, 50% at 15), capped at 80% recent from day 30; recent = reviews per day over the last 90 days of Fast Update snapshots, ranked against 8+ growing peers (city + family, else city) and put on their lifetime scale; and the Foursquare boost `1 + Foursquare ^ Foursquare exponent` (factor fixed at 1, so at most 2×). The answers never restate a setting's value.
