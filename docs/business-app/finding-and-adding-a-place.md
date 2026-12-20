# Finding and adding a place

An owner reaches their place in Mesita Business through one search on the **Places** pill of their organization's page (`/places` and `/add` lead there, MESITA-6720). A place Mesita already holds is claimed; a Google listing Mesita does not hold yet is added in one tap and then claimed. Adding a place never makes it yours: the claim that follows is what proves it ([Onboarding: the claim](onboarding-claim.md)). The team that runs a place afterwards is [Managers](../managers/README.md).

## Places

Places is the first pill of the organization's page (`/organizations/<id>`, `src/app/(console)/organizations/[id]/page.tsx` over `components/claim/PlacesBody.tsx`; MESITA-7545, Pato, 2026-12-20: "merge organization and places into one button, and the same page"). `/places` redirects to it ([Organizations](../managers/organizations.md#in-the-console)). Your places come first and the search opens only when asked (MESITA-7544). Each part has a 20 px title over one grey line. Top to bottom:

1. **Your places** (`PlacesBoard` over `OrganizationPlacesCard`), under "The menu shows the one in use. Switch to work on another.": the organization's places, one row each (titled **Places** on someone else's organization). A row opens its place and ends in a black **In use** pill with a tick on the open one, an outlined **Switch** on the others. The owner of the organization also has **Move** and **Remove** ([Joining, moving a place, taking a place out](../managers/joining-and-handing-over.md)); a place on offer or closing says so under its name. The page's one button, **Add a place**, is in its header, on your own organization.
2. **Add a place** (`?add=1`) opens the search (`ClaimSearch`, below) on top, in its own box titled **Add another place**, over "Type its name as Google Maps writes it, then prove it is yours."; **Cancel** closes it and brings the button back. An organization of yours with no place yet shows the box open, titled **Add your first place**, with nothing to cancel; a return from Checkout opens it too.
3. **Waiting for an answer**, under "They join your places once they are approved.": every claim and every ask to join with no seat yet. When one of them ended or was refused the title is **Your requests** and the grey line is gone.

| State | Line | Action |
|---|---|---|
| `pending` | "Mesita is checking your claim. We'll write to you on WhatsApp, usually within a day." | View (the claim's waiting panel) |
| `expired` | "Your verification ended. Prove it's yours again to keep running it." | Claim again |
| `rejected` | "Mesita didn't approve this claim.", plus "Mesita's note: …" when there is one | Claim again |
| an ask to join | "You asked to join. <name> has 30 days to answer.", declined, or not answered | View, or Claim again when it ran out |

A list with nothing in it is not drawn: a new owner sees only the search box.

## Add a place

The search box (`components/claim/ClaimSearch.tsx`) is one white card: one round field ("The name on Google Maps, e.g. Cuerno Calzada"; Enter searches at once; it takes the focus when the box opens) over the results. The old address, `/add` (`src/app/(console)/add/page.tsx`), redirects to it and keeps a Checkout return's query.

**The search** starts after two letters, 400 ms after the last key, and calls `business-place-find`. It runs Mesita's Name pipeline with the caps of Discovery's Business search box: Google Autocomplete and Text Search, places only, Google's order, at most 20 rows. It sends no location bias, so the owner types the city. With nothing typed, and only while you run no place, it lists Mesita places, most reviewed first, while the stored `name.admin.emptyQuery` is on (it has no switch); that list reads Mesita alone and costs no Google call. How the Name pipeline works is [Search](../search/README.md).

**The budget.** Each search, and each Google preview, takes a slot from `business_search_take` before Google is called: 200 a rolling day per account (`SEARCHES_PER_DAY` in `_shared/business/claim-search.ts`). Past it the search says to try tomorrow.

**The results** come in two groups, each under a grey line that says what its button does: **Already on Mesita · claim it**, then **Not on Mesita yet · add it and claim it**. A row shows the photo, the name over one grey line and one action. Claim and Add and claim are the main buttons, as are those of the dialogs they open; Open and Claimed are outlined:

| Row | Line | Action |
|---|---|---|
| A place you run | "You run this place" | Open (the place's first page, `placeHomeHref`) |
| A place Mesita holds | its address | Claim (the claim dialog) |
| Your claim waiting or ended | "Mesita is checking your claim" or "Your verification ended" | Claim |
| Someone else holds the owner seat | "Run on Mesita by p•••@domain" | Claimed |
| A Google listing Mesita lacks | its address | Add and claim |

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
