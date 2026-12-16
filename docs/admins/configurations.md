# Configurations

The Configurations group holds the live settings the server reads, one page per system. Changing a value here changes how the product behaves from the next request or run, with no deploy. This page says what each page controls and how saving works; the systems themselves are explained in their own folders, and live numbers are read on the pages, never copied into Docs.

## How every configuration page works

- The list of pages is code: `CONFIGURATIONS_NAV` in `apps/web-admin/src/components/Sidebar.tsx`. Never copy it into another list.
- A page reads its settings on the server (most through `admin-config-get`, which answers one section of `app_config`), edits them in a client form, and saves through its section's function (most through `admin-config-update`). Save stays off while the settings failed to load.
- A save sends only what changed, with the time the page loaded the settings (`expectedUpdatedAt`). If anyone saved since, or the stamp is missing, the server answers 409 `config_conflict`, writes nothing, and the page says to reload.
- A control the server obeys is marked **Enforced**; one that saves but no code reads yet is marked **Not wired**.
- A configuration page shows settings only, never a log, feed or event list. Those live on Activity › Logs. No exception (Pato, 2026-12-14, MESITA-6947).
- Every page ends in an **FAQs** card (kit `FaqCard`, questions in each route's `faqs.tsx`), every question closed. Answers explain how a setting works and never restate its value.

## The pages

- **Models** (`/models-config`): one AI jobs card with one row per AI job that runs, each named by the job and its model. Two choices are editable: the model the Discovery chat answers with (saved on `models_config`) and the web-search preset the Enricher uses (saved on `enrichment_config`); the other models are fixed in code and shown read-only. One Save writes both halves. A change applies from the next run and changes what a run costs.
- **Atlas** (`/families`): the Mesita Families, the Google categories Mesita allows and does not allow, and the Mesita Tags, with the Limits card (how many families, Presentation characters and tags the Description step keeps on Create and on Enrich, under a hard maximum; saved through the `enricher` section). The family list is what the Description step picks from; each family's meaning is what the model reads. Read through `admin-families-get`. See [Families](../families/README.md) and [Atlas](../atlas/README.md).
- **Creation** (`/enricher-config/creation`): how a new place is created and built: Create's steps 0–8, the build's settings (links, reviews, images, models and prompts) and its cost per place, and "Create the profile on open · admin app". See [Creation](../creation/README.md).
- **Updation** (`/enricher-config/uprich`): Fast Update, Deep Update and Rebuild on one page, each with when it runs, what it touches, and a cost estimate per place built from the same rates as the Cost page (`enricher-config/cost-model.ts`). It shows only the prompts the backend ships. See [Updation](../updation/README.md) and [Enrichment](../enrichment/README.md).
- **Edition** (`/edition-config`): the rules a hand edit must pass: **Check photos** and **Check text** (OpenAI's moderation on what an owner or a guest uploads or types), the moderation kinds that refuse, and the caps on a hand edit: a place's largest photo, most photos, longest description, most tags and most families; a guest's longest name and the wait between Instagram photo copies. Saved through the `edition` section of `admin-config-update`. It shows no refusals. See [Edition](../edition/README.md).
- **Discovery** (`/filters-config`): how guests find places. See below.
- **Memo** (`/memo-config`): the chat agent guests talk to. **Voice** is who Memo is and how it talks; empty means Mesita's own voice, which the page shows under the box and **Start from this** copies in. **Search** is how many places a search hands Memo and the lowest match it keeps. Both are slices of the Discovery settings (`chat`, `deep`) and save through its path. The fixed rules stay in code; the model is on Models and the daily limits on [Limits](limits.md). See [Chat agent](../chat-agent/README.md).
- **Reservations** (`/reservations-config`): the reservation voice agents. **Testing** chooses who the agent phones when a guest books (Test number, Guest's phone, or Production, calling places), shown as a chip. **Calls** is the stop switch that parks every outbound call (the inbound line still answers), sets the longest a call may last, and shows the per-caller daily cap on Mesita's line, which is set on [Limits](limits.md). **Retries** sets how many times the agent calls again when a place does not answer, and when. **Call cost** shows what calls cost on ElevenLabs over the last 30 days (`admin-call-cost-get`). A save that turns Production on or resumes stopped calls confirms first, naming each change. Saved through the reservations section of `admin-config-update`. See [Reservations](../reservations/README.md).
- **Payments** (`/payments`): every price on the platform, what every place sells and the money rules. See below.

## Discovery

One page, no subpages: a pinned jump row, the page's one "Config last saved" line, then these cards, then the FAQs.

- **Score overlay**: show each place's score numbers over its photo on the phone's Home. Off by default.
- **Lanes**: one row per lane: Places and Map and City, each Organic and Inorganic, then Buy Credits and Pay Bill. Each row holds its batch size, half distance and score exponents. An Organic lane's Premier exponent is fixed at 0, the Map's lanes take no distance numbers, and only Buy Credits and Pay Bill have a Payments exponent; those two edit just Batch size, Half distance, Distance exponent, Premier exponent and Payments exponent. Nearby's and Popular's lanes are hidden while Home is one list; their stored numbers are kept.
- **Timing periods**: read-only.
- **Feeds**: how each feed weaves its two lanes, the gap between ads, the Premier multiplier, Home's Temperature, and the Map's most pins and marks.
- **Map**: when the Search map reloads.
- **Search bars**: the guest Search bar (Autocomplete and Text Search, locations, minimum Google and the popularity root) and the Admin & Business search, one Save for both.
- **Social**: Home › Social's length and how a place's likes are ranked for the Home preview.

Each card saves only its own slices of the Discovery settings (`BOX_SLICES` in `PipelineBoxes.tsx`, pinned by `actions.test.ts`; each card is its own file beside it, such as `LanesBox.tsx`), so two cards never overwrite each other. When the stamp moved only because another card saved, and this card's own settings still read as it loaded them, the card saves on the fresh stamp; a save also hands the stored values to the other cards. A stamp that is not an ISO timestamp answers 400. What each number means is in [Discovery](../discovery/README.md).

## Payments

**Payments** (`/payments`) is the money page for every place: `/payments-config` and `/pricing` redirect here. An open voucher dispute shows first as an alert. Then five groups:

- **Prices**: the price boxes (below).
- **What every place sells**: the **Vouchers** catalog the prices make (`admin-voucher-prices-get`); **Cost to the place** (the bonus is paid in food, at menu prices); and the **Prepay preview** order, which decides which one voucher Home's card, Search, the Wallet and the place screen show (the first in this order the place sells), saved through `admin-cashback-defaults-save`.
- **Money rules**: the **Money** card (pause buying, express wallets, the pay window, the Pay Bill disconnect tolerance; see [Money and Notifications](money-and-notifications.md)), the **Checkout copy** card, and the currencies.
- **How it is going**: **Voucher sales** by week (`admin-voucher-sales-get`), the **Pay Bill** offer stats (`admin-bill-offer-stats-get`), and **Money issues**.
- **Adds and Premier**: **Places added per week**, the **Add and upgrade funnels** (`admin-pricing-funnel`) and **Premier subscriptions** (resync, release and override through `admin-premier-ops`).

**Checkout copy** (`CheckoutCopyCard.tsx`, actions in `checkout-copy.ts`) edits the `checkout_copy` section: the legal lines about refunds and invoices shown at checkout, each in English and Spanish. Each box shows its length against the server's bound. Save sends only the changed boxes. A 400 shows the server's sentence under the box it names; the card holds no copy of the rules. A 409 writes nothing: the card keeps what you typed, shows the fresh stored line beside any box whose stored line also moved, and never re-sends on its own. What a line may say is in [Credits](../credits/README.md).

**Money issues** (`MoneyIssuesCard.tsx`, `/payments#money-issues`; `/money-issues` redirects here) lists, in order: the nightly money check (checks that failed to run, open findings, findings cleared in the last 7 days), then credit purchases, then bill payments that need a hand. Each row offers **Retry settle** and **Mark resolved**, through `admin-money-issues-list`, `admin-settle-retry` and `admin-money-issue-resolve`. A "Test mode" chip shows when Stripe runs in test mode. See [Disputes and refunds](../disputes-and-refunds/README.md).

## Prices

The **Prices** group of Payments sets every price by hand, in boxes read through `admin-pricing-get` and each saved alone through `admin-pricing-save` after a confirm that lists every changed number as was → now.

- **Small**, **Medium** and **Big voucher**: a price per selling currency (MXN, USD, CAD) and one bonus percent; the box shows the bonus and what the guest gets. Every place sells the same vouchers and only switches each on or off. Medium is off sale and sells nowhere; its box stays because the stored ladder Small ≤ Medium ≤ Big still holds. The three voucher boxes share one stamp.
- **Mesita's fee**: on Buy Credits and Pay Bill, and on bids, shown locked; nobody can change it. It is charged on the price, never on the bonus. See [Mesita's fee](../pricing/README.md).
- **Price to add a place** and **Premier · US$ a year**: one US$ price each, the same in every country. Premier is the one plan (stored as `premier_pro_cents`). A save that gives a country its own price is refused 400 `price_key_not_default`, and the table's check `platform_prices_one_price_check` refuses it too. Each save first makes the price a Stripe Price in the server's Stripe mode and stores its id; each box shows the Price it charges, and a box with no Price for its amount lets you save the same number to create one. See [Pricing](../pricing/README.md).
- **Max** is retired and has no box. `premier_max_cents` stays stored for places that still hold Max days, and a save that names it is refused 400 `plan_retired`. Premier may cost any allowed price: it no longer has to stay under Max.
- **Credit line sizes**: read-only, set in code.

A stale or missing stamp answers 409 `config_conflict`. When a bought voucher's bonus lands is a code constant, not on the page.

Under the boxes:

- **Places added per week**: every add, by week, from `funnel_events`; the baseline paid adds are judged against. See [Creation](../creation/README.md).
- **Add and upgrade funnels** (`admin-pricing-funnel`, read-only): of the flows started in the last 30 days, how many reached each step; the upgrades waiting at the claim; and Stripe webhook events that did not land cleanly, each with a Resync button.
- **Premier subscriptions**: enter a place id (or none, for the newest rows) to list its Premier subscription rows. Each row offers **Resync** from Stripe, **Release** a stuck reservation and **Override** a live row's tier (Premier, or Max (retired) for old rows) until a date; Release and Override confirm and need a note. All go through `admin-premier-ops` and are logged with who, when, before and after. See [Premier](../premier/README.md).
