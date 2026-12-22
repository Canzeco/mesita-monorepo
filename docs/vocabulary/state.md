# Place states

A **state** is a value Mesita owns and can change. Operators read a place's states in boxes on its Admin page (Mesita Business's Admin tab, which the admin console's Places opens). The rules behind each state are in [Places › Place states](../places/README.md); these are the words.

- **state** — the house word for a value Mesita owns. "status" is reserved for a payload Mesita did not author (HTTP, Stripe, Google), a ticket's status, and database columns (`places.status`).
- **Box** — where a state lives. A place holds five: **Place · Profile · Team · Premier · Commerce**, with capacity inside Commerce. Mesita Business's Admin › States reads by box (MESITA-7691, `placeBoxes`, `packages/place-profile/src/lib/place-boxes.ts`).
- **Kind** — every state is a **life cycle** (one value at a time, out of a short ordered list), a **switch** (On or Off) or a **fact** (a word, an amount or a date).
- **The words by box**, the same in Mesita Business and the admin console:
  - **Place** — **New · Live · Hidden · Deleted**. New: its first build runs. Live: guests see it. Hidden: switched off, by a person, by Google's closure or by Mesita closing it. Deleted: removed for good.
  - **Google status** — **Trading · On break · Shut down · Unknown**: Google's OPERATIONAL, CLOSED_TEMPORARILY, CLOSED_PERMANENTLY, or nothing yet.
  - **Profile** — **Basic · Full**. Basic: only what Create read from Google. Full: a build completed.
  - **Build** — **Idle · Running · Failed**.
  - **Owner** — **Unclaimed · Claim pending · Owned**.
  - **Premier** — **Free · Premier**.
  - **Commerce** — **None · Setup · Selling · Blocked**.
  - **A product** (Pay Bill, Card pay, Small voucher, Big voucher, Bids) — **Off · Stopped · On**. Off: the owner's switch. Stopped: switched on, and something else stops it. On: a guest can use it now.
- **One vocabulary** — the admin console says these same words (MESITA-7698); it read Building · Pulsing · Rebuilding · Built · Disabled until then. Both consoles read them from `place-boxes.ts` (`PLACE_WORD`, `PROFILE_WORD`, `BUILD_RUNNING`, `PLACE_VERB`), never retyped. Stored names, wire keys and Edge Function names keep theirs: `places.status` `building` · `active` · `paused` · `archived`, the search keys `building` · `pulsing` · `enriching` · `enriched` · `disabled` · `deleted` (`GENERAL_STATE_FACTS`, `apps/web-admin/src/lib/state-vocabulary.ts`), the trigger `pulsing_off_disables_the_place`, the doors `admin-place-listed-set` and `business-place-listed-set`.
- **Show · Hide** — the two staff buttons that move a place between Live and Hidden, in Special actions and on Multiple Places. They read Enable and Disable until MESITA-7698 (decision: a button says what it does to the state it writes).
- **Build running** — a build runs on a place that is already live: the Build life cycle's Running, said where one word stands for the whole place.
- **The one state** — the admin console's lists (Multiple Places, Places) read one word a place, the strongest first: **Deleted · Closed · New · Hidden · Build running · Live**. **Live** is none of the others: guests can see the place. **Closed** is the admin console's only: its read carries Mesita's closure stamp (`places.closed_at`), which Mesita Business's does not, so Business reads a closed place Hidden. A place only Google has reads **Not on Mesita** (`placeWord`, `apps/web-admin/src/app/(app)/manage-multiple/list-rows.ts`).
- **Stripe Account states** — **None · Onboarding · In review · Connected · Action needed · Payouts paused · Restricted · New owner** ([Stripe Connect](../stripe-connect/README.md)).
- **Links found** — the flags `google_found`, `instagram_found`, `facebook_found`. No page lists them (MESITA-7539); the links are on Business › Profile › Links.
- **Action States** — **Accepts reservations** (`reservations_enabled`) and the money switches. No build (Create or Rebuild) rewrites them.
- **Enrichment steps** — not states: a completeness meter for the Enricher's ladder, **0. Seed · 1. Details · 2. Serp · 3. Links · 4. Social · 5. Reviews · 6. Images · 7. Description · 8. Vectors** (`CRENUP_STEPS`). Create runs 0 to 8, the whole pipeline (MESITA-6926); **Rebuild** (flow id `enrich`) runs 1 to 8 again as one task, only on places with no owner. [Enrichment](../enrichment/README.md).
- **Opens and likes counted** — the unique signed-in members who opened or liked the place, from `place_activity` (`profile_stats`, built in `_shared/places/place-overview.ts`).
