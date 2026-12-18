# Settings

The Settings group (it read Configurations until MESITA-7316) holds the live settings the server reads, one page per system. Its first row, **Places** (`/families`), is one page of four sections, Categories, Creation, Updation and Edition, with no tabs or jump row and one Save pinned at the bottom (Pato, 2026-12-18, MESITA-7366: "just one large beutiful page"). The three editors on it (the Categories limits, Creation with Updation, and Edition) write the same `app_config` row, so the page holds the row's stamp: Save runs each changed editor in turn and hands the stamp one save answers to the next; a refused one shows why, keeps its edits and stops the ones after it. A section whose read failed shows why and cannot be saved, and the others still work. The old addresses (`/enricher-config/creation`, `/enricher-config/uprich`, `/edition-config`) forward to their section. Changing a value here changes how the product behaves from the next request or run, with no deploy. This page says what each page controls and how saving works; the systems themselves are explained in their own folders, and live numbers are read on the pages, never copied into Docs.

## How every configuration page works

- The list of pages is code: `SETTINGS_NAV` in `apps/web-admin/src/components/Sidebar.tsx`. Never copy it into another list.
- A page reads its settings on the server (most through `admin-config-get`, which answers one section of `app_config`), edits them in a client form, and saves through its section's function (most through `admin-config-update`). Save stays off while the settings failed to load.
- A save sends only what changed, with the time the page loaded the settings (`expectedUpdatedAt`). If anyone saved since, or the stamp is missing, the server answers 409 `config_conflict`, writes nothing, and the page says to reload.
- A control the server obeys is marked **Enforced**; one that saves but no code reads yet is marked **Not wired**.
- A configuration page shows settings only, never a log, feed or event list. Those live on Activity › Logs. No exception (Pato, 2026-12-14, MESITA-6947).
- Every page ends in an **FAQs** card (kit `FaqCard`, questions in each route's `faqs.tsx`), every question closed. Answers explain how a setting works and never restate its value.

## The pages

- **Models** has no page since MESITA-7319: its one choice, the web-search preset the Enricher uses (`enrichPerplexityPreset` on `enrichment_config`), is the Models card at the top of Creation and saves with Creation's Save. Every other model is fixed in code. `/models-config` forwards to Creation. The `models` config section left the server with the page (a section no page names fails `config-section-callers.test.ts`), so `models_config` has no admin save: Memo's model changes by SQL or a migration. Under that choice the card lists every model Mesita runs, read-only (MESITA-7327): the Enricher, Memo and place embeddings as `models_config` stores them (changed by migration), then the safety check's model and the reservation agents' model, voice and listening model as the code holds them. `admin-config-get` builds the list from the values the serving code reads (`_shared/admin/models-meta.ts`), so the page keeps no copy.
- **Places › Categories** (`/families#s-categories`): the Mesita Families, the Google categories Mesita allows and does not allow, and the Mesita Tags, with the Limits card (how many families, Presentation characters and tags the Description step keeps on Create and on Enrich, under a hard maximum; saved through the `enricher` section). The family list is what the Description step picks from; each family's meaning is what the model reads. Read through `admin-families-get`. See [Families](../families/README.md) and [Places](../places/README.md).
- **Places › Creation** (`/families#s-creation`): how a new place is created and built: Create's steps 0–8, the build's settings (links, reviews, images, models and prompts) and its cost per place, and "Create the profile on open · admin app". See [Creation](../creation/README.md).
- **Places › Updation** (`/families#s-updation`): Fast Update, Deep Update and Rebuild, each with when it runs, what it touches, and a cost estimate per place built from the same rates as the Cost page (`enricher-config/cost-model.ts`). It shows only the prompts the backend ships. See [Updation](../updation/README.md) and [Enrichment](../enrichment/README.md).
- **Places › Edition** (`/families#s-edition`): the rules a hand edit must pass: **Check photos** and **Check text** (OpenAI's moderation on what an owner or a guest uploads or types), the moderation kinds that refuse, and the caps on a hand edit: a place's largest photo, most photos, longest description, most tags and most families; a guest's longest name and the wait between Instagram photo copies. Saved through the `edition` section of `admin-config-update`. It shows no refusals. See [Edition](../edition/README.md).
- **Discovery** (`/filters-config`): how guests find places. See below.
- **Memo** (`/memo-config`, off the rail while Memo chat is switched off): the chat agent guests talk to. **Voice** is who Memo is and how it talks; empty means Mesita's own voice, which the page shows under the box and **Start from this** copies in. **Search** is how many places a search hands Memo and the lowest match it keeps. Both are slices of the Discovery settings (`chat`, `deep`) and save through its path. The fixed rules stay in code; the model is stored on `models_config` and the daily limits on [Limits](limits.md). See [Chat agent](../chat-agent/README.md).
- **Reservations** (`/reservations-config`): the reservation voice agents. **Testing** chooses who the agent phones when a guest books (Test number, Guest's phone, or Production, calling places), shown as a chip. **Calls** is the stop switch that parks every outbound call (the inbound line still answers), sets the longest a call may last, and shows the per-caller daily cap on Mesita's line, which is set on [Limits](limits.md). **Retries** sets how many times the agent calls again when a place does not answer, and when. Call cost is on Analysis › Cost. A save that turns Production on or resumes stopped calls confirms first, naming each change. Saved through the reservations section of `admin-config-update`. See [Reservations](../reservations/README.md). **Rules** (MESITA-7327) prints, read-only, what the code enforces: the largest party, how far ahead a guest may book, the 00:00–06:00 block, the last table before closing, the calls one place gets in a day, and the monthly limit as Limits holds it. The first four come from the server's own constants (`rules` on the `reservations` section read), so the page keeps no copy.
- **Payments** (`/payments`): every price on the platform, what every place sells and the money rules. See below.

## Discovery

One page, no subpages: a pinned jump row, the page's one "Config last saved" line, then these cards, then the FAQs.

- The **Score overlay** switch left the page (MESITA-7319). `general.showScores` stays on the stored config, off in production; the guest app still reads it.
- **Lanes**: one row per lane: Places and Map and City, each Organic and Inorganic, then Buy Credits and Pay Bill. Each row holds its batch size, half distance and score exponents. An Organic lane's Premier exponent is fixed at 0, the Map's lanes take no distance numbers, and only Buy Credits and Pay Bill have a Commerce exponent (it read Payments exponent until MESITA-7373); those two edit just Batch size, Half distance, Distance exponent, Premier exponent and Payments exponent. Nearby's and Popular's lanes are hidden while Home is one list; their stored numbers are kept.
- **Feeds**: how each feed weaves its two lanes, the gap between ads, the Premier multiplier, Home's Temperature, and the Map's most pins and marks.
- **Map**: when the Search map reloads, and the **Place floors** (MESITA-7327): the least Google stars, Google reviews and Popularity a place needs (`map.minRating`, `map.minReviews`, `map.minPopularity`; 0 is off). A place under a floor is refused by Create, Add a place, Find and Google Search and left off the Map. They were stored and enforced with no control before.
- **Search bars**: the guest Search bar (Autocomplete and Text Search, locations, and minimum Google; the popularity root keeps its stored value and has no field since MESITA-7319) and the Admin & Business search, one Save for both.
- **Social**: Home › Social's length and how a place's likes are ranked for the Home preview.

Each card saves only its own slices of the Discovery settings (`BOX_SLICES` in `PipelineBoxes.tsx`, pinned by `actions.test.ts`; each card is its own file beside it, such as `LanesBox.tsx`), so two cards never overwrite each other. When the stamp moved only because another card saved, and this card's own settings still read as it loaded them, the card saves on the fresh stamp; a save also hands the stored values to the other cards. A stamp that is not an ISO timestamp answers 400. What each number means is in [Discovery](../discovery/README.md).

## Payments

**Prices** (`/payments`; the row read Payments until MESITA-7316) is the money settings page for every place: `/payments-config` and `/pricing` redirect here. Three groups:

- **Prices**: the price boxes (below).
- The **Prepay preview** order left the page (MESITA-7319). The stored order (`cashback_defaults.preview_order`) still decides which one voucher Home's card, Search, the Wallet and the place screen show Changing it takes SQL: its save door left with the card (MESITA-7334).
- **Money rules**: the **Money** card (pause buying, express wallets, the pay window, the Pay Bill disconnect tolerance; see [Money and Notifications](money-and-notifications.md)), the read-only **Switches** card (the fee, gifts, the purchase caps, the Bids interest and every feature flag, MESITA-7322) and the **Checkout copy** card.

Sales, money issues and the funnels are not here: they are on [Tickets › Sales](system-and-activity.md#logs) (MESITA-7316).

**Checkout copy** (`CheckoutCopyCard.tsx`, actions in `checkout-copy.ts`) edits the `checkout_copy` section: the legal lines about refunds and invoices shown at checkout, each in English and Spanish. Each box shows its length against the server's bound. Save sends only the changed boxes. A 400 shows the server's sentence under the box it names; the card holds no copy of the rules. A 409 writes nothing: the card keeps what you typed, shows the fresh stored line beside any box whose stored line also moved, and never re-sends on its own. What a line may say is in [Credits](../credits/README.md).

## Prices

The **Prices** group of the Prices page sets every price by hand, in boxes read through `admin-pricing-get` and each saved alone through `admin-pricing-save` after a confirm that lists every changed number as was → now.

- **Small** and **Big voucher**: a price per selling currency (MXN, USD, CAD) and one bonus percent; the box shows the bonus and what the guest gets. Every place sells the same vouchers and only switches each on or off. The two boxes share one stamp. Medium is off sale and has no box: a save that does not name it moves its stored price and bonus between Small's and Big's, so the ladder Small ≤ Medium ≤ Big never refuses a save (`mergeVoucherInput`, MESITA-7271).
- **Price to add a place** and **Premier · US$ a year**: one US$ price each, the same in every country. Premier is the one plan (stored as `premier_pro_cents`). A save that gives a country its own price is refused 400 `price_key_not_default`, and the table's check `platform_prices_one_price_check` refuses it too. Each save first makes the price a Stripe Price in the server's Stripe mode and stores its id; each box shows the Price it charges, and a box with no Price for its amount lets you save the same number to create one. See [Pricing](../pricing/README.md).
- **Max** is retired and has no box. `premier_max_cents` stays stored for places that still hold Max days, and a save that names it is refused 400 `plan_retired`. Premier may cost any allowed price: it no longer has to stay under Max.

A stale or missing stamp answers 409 `config_conflict`. When a bought voucher's bonus lands is a code constant, not on the page.

Under the boxes:

- **Places added per week**: every add, by week, from `funnel_events`; the baseline paid adds are judged against. See [Creation](../creation/README.md).
- **Add and upgrade funnels** (`admin-pricing-funnel`, read-only): of the flows started in the last 30 days, how many reached each step; the upgrades waiting at the claim; and Stripe webhook events that did not land cleanly, with the ids each names.
