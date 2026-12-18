# Finding and adding a place

An owner reaches their place in Mesita Business through one search, **Find your place**, on the **Switch place** page (`/places`; `/add` redirects there, MESITA-6720). A place Mesita already holds is claimed; a Google listing Mesita does not hold yet is added in one tap and then claimed. Adding a place never makes it yours: the claim that follows is what proves it ([Onboarding: the claim](onboarding-claim.md)). The team that runs a place afterwards is [Managers](../managers/README.md).

## Places

`/places`, titled **Switch place** (`src/app/(console)/places/page.tsx`), is one page (Pato: "add a place and select … must be the same page"): the search (`ClaimSearch`) on top, then `PlacesBoard`, the places you are connected to: an ink **Working on** card for the place the menu is working on (photo, name, role, Edit profile), and **Your places**, one row per place you run, asked to run, or lost. The working place's row says **Working on it**; the others say Select. Open is wine, the Business action colour ([Colour](../brand/colour.md)). A new owner with no place sees only the search.

Each Your places row has a state from `business-identity-get` and one next action:

| State | Line | Action |
|---|---|---|
| `owner` (also editors) | "You run this place" | Select, Open |
| `pending` | "Mesita is checking your claim. We'll write to you on WhatsApp, usually within a day." | View (the claim's waiting panel) |
| `expired` | "Your verification ended. Prove it's yours again to keep running it." | Claim again |
| `rejected` | "Mesita didn't approve this claim.", plus "Mesita's note: …" when there is one | Claim again |

Mesita staff with no place of their own keep the board, with an empty Your places list.

## Add a place

The search on `/places` (`components/claim/ClaimSearch.tsx`) shows the label **Find your place**, one big round field ("The name on Google Maps, e.g. Cuerno Calzada"), a wine Search button and a tip to type the name as Google Maps writes it and add the city when the name is common. The old address, `/add` (`src/app/(console)/add/page.tsx`), redirects to it and keeps a Checkout return's query.

**The search** starts after two letters, 400 ms after the last key, and calls `business-place-find`. It runs Mesita's Name pipeline with the caps of Discovery's "Admin & Business Searchbar Pipeline" box: Google Autocomplete and Text Search, places only, Google's order, at most 20 rows. It sends no location bias, so the owner types the city. With nothing typed it lists Mesita places, most reviewed first, only while that box's "Show results on an empty query" is on; that list reads Mesita alone and costs no Google call. How the Name pipeline works is [Search](../search/README.md).

**The budget.** Each search, and each Google preview, takes a slot from `business_search_take` before Google is called: 200 a rolling day per account (`SEARCHES_PER_DAY` in `_shared/business/claim-search.ts`). Past it the search says to try tomorrow.

**A result row** shows the photo, the name over its address, a tag from the `sm` breakpoint and one action. Claim and Add and claim are wine, as are the main buttons of the dialogs they open; Open and Claimed are outlined:

| Row | Tag | Action |
|---|---|---|
| A place you run | "You run this place" (green) | Open (the place's first page, `placeHomeHref`) |
| A place Mesita holds | "On Mesita" (pink) | Claim (the claim dialog) |
| Your claim waiting or ended | "Mesita is checking your claim" or "Your verification ended" | Claim |
| Someone else holds the owner seat | "Run on Mesita by p•••@domain" | Claimed |
| A Google listing Mesita lacks | "Not on Mesita yet" (grey) | Add and claim |

A row Mesita holds shows its listing phone masked, so the owner knows which number the claim call will ring. Archived places never appear. While a search runs the list says "Looking on Mesita and Google Maps…"; with no result it says "Google Maps doesn't know that name either. Check the spelling, or add the city."; a failed search keeps the field and offers Try again. The search is the same for everyone, Mesita staff included; staff can still open any place directly.

## Adding a listing Mesita lacks

**Add and claim** opens a dialog (`AddPlaceDialog`) with Google's preview first: `business-place-find` with `preview_place_id` makes one Google Details read and shows a 16:10 hero of Google's first photo with its author credit, the name, category, stars, review count and address. Nothing is stored, and a failed preview still lets the owner add. The dialog says the place is not on Mesita yet, that adding it creates its profile from Google, and that it does not make the place theirs.

On **Add and claim**, `business-place-create` runs:

1. It checks the caller is a Google account and makes sure their `consumers` row exists, before any Google spend.
2. A Google place Mesita already holds answers `created: false` and opens that place.
3. Otherwise it creates the place from Google's listing (dedupe, the Google spine, ready) and answers 201 `created: true`. There is no daily add limit.
4. Every outcome writes one `place_open_events` row.
5. Create starts the whole build itself and answers `building: true`; the dialog shows "Building the profile… This takes about two minutes." and asks the same door again every 3 seconds (`lib/wait-for-build.ts`) until the place is live, giving up after 5 minutes with a line that it will appear shortly. How a place enters Mesita and fills its profile is [Creation](../creation/README.md) and [Enrichment](../enrichment/README.md).

While it runs, the buttons give way to the create steps ("Reading Google's listing…", "Writing its profile…", "Almost ready…") and the dialog cannot be closed. A deleted account is refused with `account_deleted`; any other refusal shows the server's sentence. Then the claim dialog opens for the new place with "We added (the place) to Mesita… Now prove it's yours." If that second read fails, the app goes to `/claim/<id>?added=1` instead.

**Paid add.** While Settings › Places › Creation's charging switch is on, Add and claim first shows what adding costs, **Add place** US$20, with a referral code field that takes 20% off while referrals are on (`components/claim/AddTierStep.tsx`, `AddCodeField.tsx`, MESITA-6759) and pays in Stripe Checkout before the place is made; Checkout returns to `/places?place_create=<row>` and the page polls until the place exists, then waits out the build the same way and opens its claim. Paying grants no control. Premier is not sold here (MESITA-7219); the owner buys it on the place's Premier page. With the switch off, Add and claim is free. The rules are [Premier](../premier/README.md).

## From the guest app

On the phone, a guest place screen's menu offers **Is this your business?**, which opens the claim on the app's own Business side (`/business/claim/<id>`), not this console. A link to `/claim/<id>` on the web survives sign-in through the deep-link cookie ([Sign-in](sign-in.md)).
