# Places, Multiple Places and Reservations

Three rail rows find and work on places: Places for one and Multiple Places for many at once, the first two rows of Objects, and Reservations for every reservation ticket, under Activity. Commerce is in [Activations and People](credit-lines-and-people.md).

## A place opens in the Business app

Every place page (profile, reviews, preview, Premier, the staff-only Admin tab) lives in `apps/web-business` at `/places/<id>/…`. The console builds that link from `NEXT_PUBLIC_BUSINESS_URL` (`src/lib/business-url.ts`); when it is unset the place name is plain text. Never rebuild a place page in the console. The Business place pages are in [Business app](../business-app/README.md).

## Multiple Places

**Multiple Places** (`/manage-multiple`) is where places are found, created and refreshed in bulk. It is three cards, in order (Pato, 2026-12-18, MESITA-7378): Google Search, Mesita Search, Actions. There is no list to filter or pick from: the box of Google Place IDs in Actions is the one input.

1. **Google Search** runs one search per line, with a number of results each and an optional country, through the app's `/api/bulk-search` route and `admin-places-discover`. Google Place IDs may be typed there too. Discovery's place rules apply, and the card says how many places it found, how many the rules removed, which searches found nothing and which failed. What it finds is added to the Actions box.
2. **Mesita Search** is one button, **Select all**, with the count. It adds every place on Mesita to the Actions box. The catalogue loads through `admin-places-search`, 2,000 places per batch, up to 50 batches; if a batch fails the card keeps what it has and offers Retry from where it stopped. A place with no Google Place ID cannot be selected, since every write goes by that ID, and the card says how many those are.
3. **Actions** holds the box of Google Place IDs, one per line, typed, pasted or from a CSV or TXT file. Under it, the places behind those IDs, 50 a page, then the bar. A typed ID is looked up before its row shows, so a place Mesita holds is never created twice. An ID Mesita lacks that no Google search found shows as the bare ID: asking Google for its name is a paid call.

**Each row** reads **one** state, the strongest first: Deleted, Closed ([Closing a place](../closure/closure.md)), Building, Disabled, Rebuilding, Live, or Not on Mesita. It does not list what a place has (Owned, Reservations, Pay Bill and the rest): Pato found that list too much (2026-12-18, MESITA-7411), and it is on the place's Admin tab in Business. A last column appears only when a row has something for it: Google's rating for a place Google found, or, after a run, what happened. A name opens the place in Mesita Business. **Download CSV** takes every row; **Clear** empties the box.

**The bar** always shows the seven actions, in this order and in one color (Pato, 2026-12-18, MESITA-7408):

- **Create**, for places not on Mesita (`admin-place-create`). It runs the whole paid pipeline: Google's facts and a quick profile, then the full build on Render. The place is **building** and hidden from guests until that build lands. Rules: [Creation](../creation/README.md).
- **Fast Update** (Google's facts, free; `admin-place-google-update`, never the photos), **Deep Update** (reviews and followers, a paid scrape; `admin-place-reviews-update`) and **Rebuild** (the whole build again, paid, only for places with no owner; `admin-place-enrich`), for places on Mesita. See [Updation](../updation/README.md) and [Enrichment](../enrichment/README.md).
- **Enable** and **Disable** (`admin-place-listed-set`), which show or hide them from guests.
- **Delete** (`admin-place-delete` sets `places.status` to `archived` through `place_archive`). The console has no undo.

**An action a place cannot take is an error on that place**, and nothing is sent for it: Create on a place already on Mesita or deleted from it; any other action on one Mesita lacks or already deleted; Enable on one already enabled, closed or still building; Disable on one guests already do not see; Rebuild on one already rebuilding. The places that can take it run, and the question first says how many others cannot. When none can, nothing runs and no question is asked. The rule is `refusal` in `pipeline.ts`.

**Before a run.** Every action but Fast Update asks first, in the bar, naming the count and whether it is paid. Delete above 10 places also asks for the number typed. One run takes 250 places at most: with more in the box, each run takes the next 250 that the same action has not taken, and the bar says how many are left. The guard is `mayRun` in `run-places.ts`, pinned by `pipeline.test.ts`.

**How a run behaves.**

- One run at a time: the whole card is locked until it ends.
- Every write except Create first looks the places up again in one call, by exact Google Place ID.
- One server action per run fires every Edge Function call at once (the browser runs server actions one at a time, so parallel work must live in one action). The actions are `manage-multiple/actions.ts`; the place row they list, `PlaceHit`, and its read are `place-hit.ts` beside it.
- Each place then says what happened in its own row and its state is read again; the bar sums the run up and offers **Copy failed IDs**.
- Rebuild sends lists longer than 50 in chunks of 50, all at once; Render queues them. A place the function skips (it has an owner, or a run already holds it) reads **skipped**, never failed. A chunk refused whole with 409 `blocked` (`owned` or `enriching`) reads skipped for every place in it.
- Settings › Places › Creation links to `/manage-multiple`; `?find=` is no longer read.

**Re-pick families.** The button in the page's header re-runs the family prompt on every place, five at a time, through `admin-families-repick`. A dry run first says what a run would touch. The run walks the catalogue by cursor, retries a failed batch once, can resume after a reload, and writes through an RPC that keeps an undo row per place. Its progress shows in a card above the list. Families are explained in [Families](../families/README.md).

## Places

**Places** (`/manage-single`, Objects; it read Single Place until MESITA-7409, Pato 2026-12-18) finds one place by Google Place ID or by name, then lets you create, enrich or open it.

**Finding.** A name asks Google only, through Autocomplete and Text Search (`admin-places-suggest`), and shows one table. Mesita's catalogue is never searched by name; it only marks which hits Mesita holds and the name Mesita shows them by. A typed search adds one rank column, Text Search, saying where Google ranked the row (a dash when only Autocomplete found it). If the catalogue read fails, the page says so above the table. How the admin name search behaves is a Discovery setting (Search bars card).

**The row.**

- **State**: one word, the same one Multiple Places reads, the strongest first: Deleted, Closed, Building, Disabled, Rebuilding, Live. A place only Google has reads **Not on Mesita**; one Mesita holds whose read failed reads **On Mesita**.
- **Views** and **Likes**. A Google-only row dashes these. The table lists no other state (Pato, 2026-12-18, MESITA-7372 and MESITA-7411): a place's full states are on its Admin tab in Business (see [Places](../places/README.md)).
- At the row end: a Mesita row has **Open** and **Rebuild**; a Google-only row has **Create**, and gains Open and Rebuild once Mesita holds it.
- 50 rows a page, with Previous · "1–50 of N" · Next under the table.

**Rebuild** runs the whole build again, paid, on a place with no owner, and asks first every time (an already built place says so in the confirm). The row then reads Rebuilding until a fresh catalogue read says otherwise.

**Create on open.** A Google-only row's name links to Google Maps, unless Settings › Places › Creation › "Create the profile on open · admin app" is on. Then the name creates the place and opens it (`admin-place-create` with `onOpen: true`, refused 403 `create_on_open_off` when the switch is off). The Create button is never gated.

## Reservations

**Tickets › Reservations** (`/tickets?tab=reservations`) lists every reservation ticket, newest first, read-only, from `admin-reservations-list`. Each ticket shows its status from the ticket catalog (pending, calling, confirmed, declined, cancelled, expired, completed), the reserved time in the place's time zone, the party size, the place (opening in the Business app), the guest with member number and notes, the reference, and when it was asked. Test tickets are flagged, never hidden. Under each ticket is its call log: each call's result, start, end and length, what happened and the agent's summary. The reservation policy is set on Settings › Reservations; how reservations work is in [Reservations](../reservations/README.md). The page loads the newest 500 and **Load 500 older** reads the next page after the last row shown (`before: { created_at, id }`), so every ticket is reachable. A search (place, name, member number, reference) and a status filter narrow what is loaded. `?guest=<consumer id>` keeps one guest's tickets (`consumer_id` in the body); Consumers links there (MESITA-7325).
