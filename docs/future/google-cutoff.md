# If Google cuts Mesita off

**State: idea, with a plan.** Raised by Pato on 2026-12-22, by voice; written from the code and Docs on 2026-12-24 (MESITA-7653). No code or data changes with it. **Nobody has read Google's terms for this page: nothing below says what Google allows.** The lines marked **Suggestion** are the writer's.

## The worry

A Mesita place starts from Google: its ID, name, address, point, hours, stars and first photo. Two things could happen:

- **The key is cut.** Every call with `GMP_KEY` and the map keys stops answering.
- **Google forbids the keeping.** The calls still answer, but Mesita may not store Google's data as its own record, or may not show Google's photos.

Standing decisions this plan keeps: Create keeps Google's data in Mesita's storage; Google's name finds a place and `places.name`, Mesita's copy, is what shows; Foursquare stays; busy hours come from Google through Apify or from an LLM, never Foursquare.

## What Mesita holds that came from Google

**Stored** means a copy is in Mesita's database or bucket. **Shown** means a guest reads it. **Search** means it is only asked of Google, live.

| Field | Stored | Shown | A second source today | The gap |
| --- | --- | --- | --- | --- |
| Google Place ID, with its history | Yes | No (it builds the Maps and review links) | None | Every create, dedupe and search join hangs from it; Mesita's own key is `places.id` |
| Name | Yes, `google_name` and its copy `places.name` | Yes | None: nobody may edit it | An owner-typed name does not exist |
| Address, city, zone, point, timezone | Yes | Yes | The owner can pin the address; the point, city and timezone have none | No owner door for the point |
| Hours, phone, website and the other links | Yes | Yes | The owner pins them; Enrich finds links on the place's site | Unowned places have Google's only |
| Price level | Yes | Yes | None | Nobody may type it |
| Google types, so the category and families | Yes | Yes | Families and tags can be edited by people; the category cannot | The type gate at Create reads Google's type |
| Open, closed for now, closed for good | Yes | It hides closed places | Guest reports | No owner switch |
| Stars and review count | Yes, with a dated history | Stars on the place profile; both feed Discovery's score | Foursquare popularity, as a boost only; its rating is stored, unused | Discovery's Google factor has no stand-in |
| The 100 newest reviews | Yes (names kept for staff, never shown) | Yes, without names | None | Mesita has no reviews of its own |
| Photos | Yes, copied into `place-images` | Yes | Owner uploads; Instagram posts through Enrich | See Photos first |
| Popular Times, so Rush | Yes | No (it feeds Discovery's Timing) | An LLM estimate, already the fallback | None |
| Google's summary | Yes | Only as raw material for the Presentation | Enrich writes the Presentation from other sources too | Small |
| Name search results and place previews | No | Yes, while typing | The signed-out web filters Mesita's own places by name | Signed-in search is Google only |
| Map tiles | No | Yes | None | Both apps draw a Google map |

Three things reach Google **without the key**, and so outlive a cut key but not a ban: the reviews, stars and Popular Times that Deep Update and Enrich read through Apify; the keyless map embed on the place profile; and the links that open Google Maps directions and Google's review form.

Not part of this plan, because they are other Google products with their own keys and terms: Google sign-in, the Google Wallet pass of Rewards, Drive menu links, and the Google page of Mesita Business.

## Photos first

Photos are the most exposed field: they are someone's work, they are what a guest sees first, and Mesita keeps copies.

What is true today:

- Create copies Google's first photo into Mesita's bucket. Enrich then ranks Google photos and Instagram posts together and copies the best ten.
- Each stored photo has a row in `place_media_assets` with its source (`google` or `instagram`) and its original address. Owner uploads have no such row. Nothing counts them. **Not measured:** how many places would have no photo without Google, and how many gallery photos are Google's.
- An owner who saves a gallery owns it: Enrich never refills it, even when it is empty.
- A guest cannot upload a photo of a place. The issue names guest photos as a source; that door does not exist.

The plan, in order. Each step is its own issue.

1. **Measure.** One read of `places.photos` against `place_media_assets` gives both numbers above, and shows whether every gallery photo can be traced to its source. A photo that cannot be traced is the first thing to fix, so Google's photos can be found and removed in one pass.
2. **Owner photos win.** They already do once an owner saves a gallery. **Suggestion:** ask for photos at Claim, so a claimed place does not sit on Google's.
3. **A rank that can leave Google out.** One setting that makes Enrich gather Instagram and owner photos only. It ships off.
4. **A place with no photo still shows.** Decide what a card and a profile draw then.
5. **Guest photos** only after that, with [Edition's checks](../edition/safety-checks.md): it is a new upload door and a moderation load.

## If the key is cut tomorrow

**Still works**

- Every place already created: its profile, photos, reviews, hours and links are read from Mesita's own tables and bucket.
- Home, the feeds, the Map's ranking, the place screen, Social, Reserve, Pay Bill, vouchers, bids, Rewards and Premier. None calls Google.
- Everything an owner edits in Business, and Claim.
- Chat: it reads a Google failure as "not found" and answers from Mesita.
- Deep Update's numbers, Foursquare and Rush, which come through Apify and an LLM.
- The signed-out web's name filter over the places on its map.

**Breaks**

- **Add a place, at every door.** Create needs one Google Details call and stops without it. The paid add reads Google for its preview before the Checkout; a payment already open when the key dies is refunded after three failed creates.
- **Signed-in search by name**, on the phone, in Business and in Admin: every query goes to Google, and the bar would read "Search is unavailable right now." Locations, address search and the reverse lookup of a point go with it.
- **Fast Update and the daily Google ID check.** Google's facts stop refreshing; a place that closes stays open on Mesita until someone reports it.
- **Rebuild.** The Render run refuses to start without the key, so no profile is rebuilt, even from sources that are not Google.
- **The maps**, if the map keys go too: the web shows "The map isn't available" with its cards; the phone's map is Google's on both platforms.

**Decays slowly:** the review history Discovery reads stops growing, so places are scored on lifetime reviews; timezones and hours go stale.

**How long to switch: not estimated.** By size, smallest first: a name search over Mesita's own places for signed-in guests; a Rebuild that runs without the Details step; an Add a place that takes the facts from the owner or the guest; another map.

## If Google only forbids the keeping

The calls work but the stored copy is the problem. Then the order is: photos (above), reviews, then the facts. Each needs the same three things: know which rows came from Google, a second source, and a way to show the place without the field. Whether the ID alone may be kept decides if the rest can be fetched again on demand.

## A second source for every field

| Field | Owner (Claim, Profile) | The adder | Foursquare | The place's site and social pages |
| --- | --- | --- | --- | --- |
| Name | Not built | Not built | Stored, unused | Possible |
| Address and point | Address yes; point not built | Not built | Address stored, unused | Possible |
| Hours, phone, links | Built | Not built | Stored, unused | Built for links (Enrich) |
| Category and families | Families built; category not | Not built | Stored, unused | Enrich infers families |
| Photos | Built | Not built | Not used | Instagram, built |
| Reviews and stars | Never (an owner must not write them) | Not built | Popularity only | None |
| Busy hours | No | No | Never | LLM estimate, built |

"Stored, unused" means the matched venue's details sit in `place_foursquare.foursquare_details` (name, categories, address, phone, website, hours, price), and no profile field reads them; a place with no Foursquare match has none.

**Suggestion:** the cheapest real cover is to let an owner type the name and set the point, and to let a profile field fall back to the Foursquare details Mesita already stores.

## Questions for the lawyer

Step 2 of the issue is theirs. Bring the first table and ask, for Google Maps Platform's current terms and the contract Mesita accepted:

1. Which of these fields may Mesita store, and for how long each? Is the Place ID different from the rest?
2. May Mesita copy Google's photos into its own storage and serve them from there? If not, what must happen to the copies already made?
3. May stars, review counts and review text be stored and shown? Does removing reviewers' names change anything?
4. May Google's data be shown off a Google map: on Home's cards, on the place profile, on mesita.ai with no map on the page?
5. Which fields need Google's attribution beside them, and in what form?
6. May Mesita compute from Google's data: the Discovery score from stars and counts, families from types, an AI Presentation from the summary and reviews, the search embedding? Who owns the result?
7. Do the terms cover reading Google Maps through Apify (reviews, stars, Popular Times), or do other terms apply? What is the exposure?
8. May Google results be joined with Foursquare's data on one place?
9. If an owner confirms or retypes a fact that first came from Google, is it then the owner's?
10. What notice does Google give before cutting a key, and what must be deleted when an account ends?
11. Does a paid Add a place, which sells the creation of a record from Google's data, change any answer?

## Why it waits

It is not in the MVP (Pato, 2026-12-22), and the lawyer's answers decide which half matters. Until then the only free step is to measure the photos.

## Where the detail lives

[Create](../creation/create.md) · [The data model](../places/data-model.md) · [Who writes each field](../places/profile-spec.md) · [The gallery](../places/gallery-and-photos.md) · [Fast Update](../updation/fast-update.md) · [Deep Update](../updation/deep-update.md) · [Images](../enrichment/ladder-images.md) · [Search](../search/README.md) · [Vendors](../operations/vendors-access-secrets.md).
