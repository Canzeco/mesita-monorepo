# Finding and adding a place

An owner reaches their place in Mesita Business through one search on the **Places** page (`/places`; `/add` leads there, MESITA-6720). A place Mesita already holds is claimed; a Google listing Mesita does not hold yet is added in one tap and then claimed. Adding a place never makes it yours: the claim that follows is what proves it ([Onboarding: the claim](onboarding-claim.md)). The team that runs a place afterwards is [Managers](../managers/README.md).

## Places

Places (`/places`, the menu's top button) is the page of the places you run (MESITA-7554). It reads `business-my-places-get` and the identity ([The place doors](../managers/place-doors.md#the-reads)). From the top, each part drawn only when it has rows:

1. **Offered to you**: places someone wants to transfer to you, with Accept and Decline ([Transferring a place](../managers/joining-and-handing-over.md#transferring-a-place-to-another-person)).
2. **Requests**: who asks to join a place you own, with Accept as editor, Accept as viewer and Decline ([Asking to join](../managers/joining-and-handing-over.md#asking-to-join)).
3. **Find a place** (MESITA-7559, Pato: "add the searchbar to add places and explore places"): the search (`ClaimSearch`, below) in its own card, always open, for everyone, Mesita staff too. Under a small **Find a place** label, the round field, and, until something is typed, one line: claim a place you own, ask to join one your team runs, or add one that isn't on Mesita yet for US$20. `#find` scrolls to it.
4. **Your places**, its count, then a table (`OwnedPlacesCard`) with the columns **Place · You are · State**. A row opens its place; **You are** is your role there; **State** is a grey **In use** on the open one, an outlined **Switch** on the others. On a place you don't own you also have **Leave**. A place on offer or Closing says so under its name, with a **Settings** pill for its owner: Transfer and Remove are on the place's Settings › Place page, not here (MESITA-7660; [Joining, transferring, removing](../managers/joining-and-handing-over.md)).
5. **What waits for an answer**, more rows of the same table: every claim and every ask to join with no seat yet, tagged **Waiting** (yellow) or **Ended** (grey).

| State | Line | Action |
|---|---|---|
| `pending` | "Mesita is checking your claim. We'll write to you on WhatsApp, usually within a day." | View (the claim's waiting panel) |
| `expired` | "Your verification ended. Prove it's yours again to keep running it." | Claim again |
| `rejected` | "Mesita didn't approve this claim.", plus "Mesita's note: …" when there is one | Claim again |
| an ask to join | "You asked to join. The owner has 30 days to answer.", declined, or not answered | View, or Claim again when it ran out |

A list with nothing in it is not drawn. With no place and nothing waiting, Your places gives way to three short steps: **1 · Find it**, **2 · Claim, join or add**, **3 · Mesita checks** (`places.step*`).

## Add a place

The search box (`components/claim/ClaimSearch.tsx`) is one white card: one round field ("The name on Google Maps, e.g. Cuerno Calzada"; Enter searches at once; it takes the focus only while you run no place) over the results. The old address, `/add` (`src/app/(console)/add/page.tsx`), redirects to it and keeps a Checkout return's query.

**The search** starts after two letters, 400 ms after the last key, and calls `business-place-find`. It runs Mesita's Name pipeline with the caps of Discovery's Business search box: Google Autocomplete and Text Search, places only, Google's order, at most 20 rows. It sends no location bias, so the owner types the city. With nothing typed, and only while you run no place, it lists Mesita places, most reviewed first, while the stored `name.admin.emptyQuery` is on (it has no switch); that list reads Mesita alone and costs no Google call. How the Name pipeline works is [Search](../search/README.md).

**The budget.** Each search, and each Google preview, takes a slot from `business_search_take` before Google is called: 200 a rolling day per account (`SEARCHES_PER_DAY` in `_shared/business/claim-search.ts`). Past it the search says to try tomorrow.

**The results** come in two groups, each under a grey line that says what its button does: **Already on Mesita · claim it**, then **Not on Mesita yet · add it and claim it**. A row shows the photo, the name over one grey line and one action. Claim and Add and claim are the main buttons, as are those of the dialogs they open; Open and Ask to join are outlined:

| Row | Line | Action |
|---|---|---|
| A place you run | "You run this place" | Open (the place's first page, `placeHomeHref`) |
| A place Mesita holds | its address | Claim (the claim dialog) |
| Your claim waiting or ended | "Mesita is checking your claim" or "Your verification ended" | Claim |
| Someone else holds the owner seat | "Run on Mesita by p•••@domain" | Ask to join (its claim form offers the ask) |
| A Google listing Mesita lacks | its address | Add and claim |

A row Mesita holds shows its listing phone masked, so the owner knows which number the claim call will ring. Archived places never appear. While a search runs the list says "Looking on Mesita and Google Maps…"; with no result it says "Google Maps doesn't know that name either. Check the spelling, or add the city."; a failed search keeps the field and offers Try again. The search is the same for everyone, Mesita staff included; staff can still open any place directly.

## Adding a listing Mesita lacks

**Add and claim** opens the guest web's Add a place box (`components/claim/AddPlaceDialog.tsx`; Pato, MESITA-7636: "the modal too add place from business console looks like shit", "use same as guest app"). It is a twin of the guest web's pre-checkout, design B ([Add a place](../guest-web/add-a-place.md), `apps/web-landing/src/components/guest/create/CreateDialog.tsx`): the two apps cannot share a component, so the markup, classes and tokens are copied, and a change to one owes the other. A card up to 520px across on a dim blurred backdrop; the listing's photo fills the top, 220px tall (190px on a phone), with the name and "kind · address" in white over a dark fade, the white close button on the photo, and, unlike the guest's, the photo's author credit at its top left; with no photo the band is plum. No stars. Under it the price (US$20, never pesos), "once, no subscription", five lines after pink checks (on Mesita Guide in about 2 minutes; a full page built by AI with photos, hours, prices and reviews; everyone on Mesita can find it; guests can reserve a table there; it isn't yours yet: you claim it next, then manage it here), the referral code field, then a 52px black **Add it to Mesita Guide · US$20** over the Stripe line and the server's no-refund line. The copy is `add.box.*`; the pitch names no network (MESITA-5265). The preview is `business-place-find` with `preview_place_id`, one Google Details read; nothing is stored, and a failed preview still lets the owner add.

On **Add and claim**, `business-place-create` runs:

1. It checks the caller is a Google account and makes sure their `consumers` row exists, before any Google spend.
2. A Google place Mesita already holds answers `created: false` and opens that place.
3. Otherwise it creates the place from Google's listing (dedupe, the Google spine, ready) and answers 201 `created: true`. There is no daily add limit.
4. Every outcome writes one `place_open_events` row.
5. Create starts the whole build itself and answers `building: true`; the dialog shows "Building the profile… This takes about two minutes." and asks the same door again every 3 seconds (`lib/wait-for-build.ts`) until the place is live, giving up after 5 minutes with a line that it will appear shortly. How a place enters Mesita and fills its profile is [Creation](../creation/README.md) and [Enrichment](../enrichment/README.md).

While it runs, the button gives way to a grey status row: the create steps ("Reading Google's listing…", "Writing its profile…", "Almost ready…") and the dialog cannot be closed. A deleted account is refused with `account_deleted`; any other refusal shows the server's sentence. Then the claim dialog opens for the new place with "We added (the place) to Mesita… Now prove it's yours." If that second read fails, the app goes to `/claim/<id>?added=1` instead.

**Paid add.** While Settings › Places › Creation's charging switch is on, Add and claim first shows what adding costs, US$20, in the box above, with a referral code field that takes 20% off while referrals are on (`AddCodeField.tsx`, MESITA-6759); while the price is read a grey bar holds its place and the button waits and pays in Stripe Checkout before the place is made; Checkout returns to `/places?place_create=<row>` and the page polls until the place exists, then waits out the build the same way and opens its claim. Paying grants no control. Premier is not sold here (MESITA-7219); the owner buys it on the place's Premier page. With the switch off, Add and claim is free: the box shows no price and the button says **Add it to Mesita Guide**. The rules are [Premier](../premier/README.md).

## From the guest app

On the phone, a guest place screen's menu offers **Is this your business?**, which opens the claim on the app's own Business side (`/business/claim/<id>`), not this console. A link to `/claim/<id>` on the web survives sign-in through the deep-link cookie ([Sign-in](sign-in.md)).
