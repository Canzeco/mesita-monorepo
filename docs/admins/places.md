# Places: Multiple Places, Single Place and Reservations

The Places group of the rail holds the pages that find and work on places: Multiple Places for many at once, Single Place for one, and Reservations for every reservation ticket. Credit Lines, the fourth row, is in [Credit Lines and People](credit-lines-and-people.md). The console only lists places; opening one takes you to its page in Mesita Business.

## A place opens in the Business app

Every place page (profile, reviews, preview, Premier, the staff-only Admin tab) lives in `apps/web-business` at `/places/<id>/…`. The console builds that link from `NEXT_PUBLIC_BUSINESS_URL` (`src/lib/business-url.ts`); when it is unset the place name is plain text. Never rebuild a place page in the console. The Business place pages are in [Business app](../business-app/README.md).

## Multiple Places

**Multiple Places** (`/manage-multiple`) is where places are found, created and refreshed in bulk. It is five numbered boxes under a sticky jump row, then a Re-pick families card. Two boxes read; three write over **one shared box of Google Place IDs**.

1. **Google Search** asks Google for places by text query (a list of queries, with a chosen number of results each) through the app's `/api/bulk-search` route and `admin-places-discover`, and can send the IDs it found to Mesita Create.
2. **Mesita Search** has one **All places** button. It loads the whole Mesita catalogue through `admin-places-search`, 2,000 places per batch, up to 50 batches; past that the summary says "(capped)". While loading it shows "Loading… N places"; if a batch fails it keeps what it has ("Loaded N; stopped: …") and offers Retry from where it stopped. The table shows 50 rows a page. A **state filter** narrows it: pick any state column (Building, Built, Premier, Owned and the rest) and a value. For **Stripe** the values are All · No account · Onboarding · Charging, each with its count, plus "?" for rows whose account could not be read. No account means no `place_payment_accounts` row in the server's Stripe mode; Onboarding means a row that cannot charge yet; Charging means `charges_enabled`. It is the same rule as the guest Pay mark (`stripeStateByPlace` and `chargesEnabledByPlace` agree), as of the account's last refresh. The filter narrows what Use these N IDs sends; a new load resets it to All. A **Find** box narrows the loaded table by name, city, street or category, together with the state filter, and the state filter has a **Closed** column (MESITA-7325). A place staff stamped closed ([Closing a place](../closure/closure.md)) shows a red **Closed** chip under its name, here and on Single Place; `admin-places-search` ships `closed_at` for it.

   **Use these N IDs** sends the shown rows that have a Google ID to Mesita Edit, 250 at a time (the shared box's cap), then **Send next 250**. After an Edit or Delete run, the box offers "States changed. Reload".
3. **Mesita Create** creates a Mesita place for each Google Place ID through `admin-place-create`. Create runs the whole pipeline: Google's facts and a quick profile, then the full build on Render (research, links, reviews, photos and the description), paid to Google, Apify, Firecrawl, Perplexity and OpenAI. The place is **building** and hidden from guests until that build lands. Creation's rules are in [Creation](../creation/README.md).
4. **Mesita Edit** has two groups of buttons:
   - **Refresh**: **Fast Update** (Google's facts, free; `admin-place-google-update`, never the photos), **Deep Update** (reviews and followers, a paid scrape; `admin-place-reviews-update`) and **Rebuild** (the whole build again, paid, only for places with no owner; `admin-place-enrich`). See [Updation](../updation/README.md) and [Enrichment](../enrichment/README.md).
   - **Visibility**: **Enable** and **Disable** (`admin-place-listed-set`), which show or hide places from guests.
5. **Mesita Delete** archives places (`admin-place-delete` sets `places.status` to `archived` through `place_archive`). The console has no undo.

**Before a run.** Create, Deep Update and Rebuild always confirm first, naming the count and that the calls are paid. Enable and Disable confirm above 10 places. Delete always confirms ("No Undo in this console") and, above 10 places, asks you to type the number. The guard is `confirmRun` in `WriteBox.tsx`, pinned by `pipeline.test.ts`.

**How a run behaves.**

- Only one run at a time, across all boxes.
- The shared box shows where its IDs came from ("N IDs from Mesita Search · filter: …") until you edit it.
- Every write box except Create first resolves the whole list to Mesita places in one lookup, by exact Google Place ID.
- One server action per run fires every Edge Function call at once (the browser runs server actions one at a time, so parallel work must live in one action). The actions are `manage-multiple/actions.ts`; the place row they list, `PlaceHit`, and its read are `place-hit.ts` beside it. Rows fill in when the run returns, each with a state glyph.
- Rebuild sends lists longer than 50 in chunks of 50, all at once; Render queues them. A place the function skips (it has an owner, or a run already holds it) reads **skipped**, never failed. A chunk refused whole with 409 `blocked` (`owned` or `enriching`) reads skipped for every place in it.
- Old links with `#enrich`, `#enable` or `#google-update` land on Mesita Edit; `#premier` lands on Mesita Search.

**Re-pick families.** The card at the foot re-runs the family prompt on every place, five at a time, through `admin-families-repick`. A dry run first says what a run would touch. The run walks the catalogue by cursor, retries a failed batch once, can resume after a reload, and writes through an RPC that keeps an undo row per place. Families are explained in [Families](../families/README.md).

## Single Place

**Single Place** (`/manage-single`) finds one place by Google Place ID or by name, then lets you create, enrich or open it.

**Finding.** A name asks Google only, through Autocomplete and Text Search (`admin-places-suggest`), and shows one table. Mesita's catalogue is never searched by name; it only marks which hits Mesita holds and the name Mesita shows them by. A typed search adds one rank column, Text Search, saying where Google ranked the row (a dash when only Autocomplete found it). If the catalogue read fails, the page says so above the table. How the admin name search behaves is a Discovery setting (Search bars card).

**The row.**

- First column: a pill, green **Mesita** when Mesita holds the place, muted **Google only** when it does not. Google only is not a failure. Under 640 px the pill moves into the Place cell.
- Then the place's general states (Building, Pulsing, Rebuilding, Built, Disabled, Deleted), its **Premier** tier as a chip (Off · Premier · Max, the words Mesita Business reads; Max only for old Max days), its place states (Owned, Stripe Account, Reservations, Credit Account, Pay Bill, Vouchers; see [Atlas](../atlas/README.md)), then Views and Likes. A Google-only row dashes these.
- At the row end: a Mesita row has **Open** and **Rebuild**; a Google-only row has **Create**, and gains Open and Rebuild once Mesita holds it.
- 50 rows a page, with Previous · "1–50 of N" · Next under the table.

**Rebuild** runs the whole build again, paid, on a place with no owner, and asks first every time (an already built place says so in the confirm). The row then reads Rebuilding until a fresh catalogue read says otherwise.

**Create on open.** A Google-only row's name links to Google Maps, unless Settings › Creation › "Create the profile on open · admin app" is on. Then the name creates the place and opens it (`admin-place-create` with `onOpen: true`, refused 403 `create_on_open_off` when the switch is off). The Create button is never gated.

## Reservations

**Reservations** (`/manage-reservations`) lists every reservation ticket, newest first, read-only, from `admin-reservations-list`. Each ticket shows its status from the ticket catalog (pending, calling, confirmed, declined, cancelled, expired, completed), the reserved time in the place's time zone, the party size, the place (opening in the Business app), the guest with member number and notes, the reference, and when it was asked. Test tickets are flagged, never hidden. Under each ticket is its call log: each call's result, start, end and length, what happened and the agent's summary. The reservation policy is set on Settings › Reservations; how reservations work is in [Reservations](../reservations/README.md). The page loads the newest 500 and **Load 500 older** reads the next page after the last row shown (`before: { created_at, id }`), so every ticket is reachable. A search (place, name, member number, reference) and a status filter narrow what is loaded. `?guest=<consumer id>` keeps one guest's tickets (`consumer_id` in the body); Consumers links there (MESITA-7325).
