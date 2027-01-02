# Field rules: menus, Presentation, reviews, the Google mark

Some profile fields have rules of their own beyond who writes them: how long the Presentation may be and how guests see it, what a menu is, how Google reviews reach a guest, how follower counts are kept, and how the Google mark is drawn. This page collects them.

## Menus

A menu is a link, never an upload. Menus live in `places.products.menu` as a list of `{ name, url }`, at most 20. The link is a Google Drive or Docs share link or any other https URL; there is no menu bucket.

Each menu may carry a headline `nutrition` estimate `{ kcal, proteinG, carbsG, fatG }`: four whole numbers from 0 to 20000. Blank means "not estimated" and the guest sees no line. A partial or out-of-range estimate is dropped by the save (`_shared/places/place-media-update.ts`) while the menu itself still saves. A zero inside a complete estimate is a real zero.

The guest's place screen (`packages/place-profile`) shows an image or PDF link in the app (`detectMenuKind`, `src/lib/menu-url.ts`) and a Drive link through Drive's `/preview` embed, with the nutrition line under the menu name. `business-place-update` accepts `products.menu`, `menu_pdf_url` and `menu_pdf_name`, but no console screen edits menus today. The Enricher never writes them.

## Presentation

The Presentation (`places.description`) is the place's paragraph of prose, inferred by the Description step and editable on Basics.

- **Length.** Storage holds at most 2,000 characters (`ENRICH_FIELD_LIMITS.description`, `_shared/enrich/enrich-field-limits.ts`). Each stage (Create, Enrich) has its own lower limit on Settings › Places › Categories › Limits. The Enrich prompt asks for about three quarters of its limit, and never above 1,500 characters.
- **Written for a guest.** The text talks about the place, never about where a fact came from or what is not known: no sources, Google attributes, listed categories or "not specified" ([the rule both writers carry](../enrichment/ladder-description.md)).
- **Cut at a sentence.** Every writer trims at the last full sentence, never mid-word (`capPresentation`, `_shared/discovery/presentation-cap.ts`).
- **What a guest sees.** The web place page (`AboutBox` in `packages/place-profile`) and the business editor always show the full text. The phone app folds a long text, with **Show more** to open it all.
- **Ownership.** An edit makes the Presentation operator-owned, so Enrich keeps it until Reset ([who writes it](profile-spec.md)).

## Followers and stars

Nobody types a follower count or a star rating. Profile holds the links; the Google Reviews card holds the stars, the review count and the Instagram and Facebook follower counts.

One core, `_shared/enrich/place-sync.ts`, refreshes them: it fetches the Google, Instagram and Facebook summaries and the Google review list. Deep Update (Update Reviews) runs it alone; Enrich folds the same patch into its draft and commits the profile once, so a failed Enrich leaves the previous profile whole. Sync sets Instagram Found and Facebook Found from its last check: an answer is true; a failure is false and keeps the last count. Google Found comes from Create and the Details step.

Saving a changed Instagram or Facebook link runs Update Reviews in the background, at most once per place every ten minutes.

## Google reviews are anonymous to guests

Guests never see a reviewer's name or photo, to limit legal exposure. `place_google.google_reviews` keeps the author as stored, and staff can see it. `consumer-place-get` sends each review as stars, comment and date only (`_shared/places/anonymous-reviews.ts`), and the place-profile review type has no author or photo field. `business-place-get` and `business-place-update` strip them the same way.

The guest's list (`packages/place-profile/src/components/place-detail/reviews.tsx`) draws the stars, date and comment in one card, with **Show more** as the last row. Above it is one line: a small Google G, "Names hidden for privacy", and a sort menu (Newest, Best, Worst) when there are two or more reviews. Sorting happens on the device over the stored reviews (the newest 100), ties newest first. Google's own "most relevant" order is not offered.

Below the list, and on an empty screen, **Leave a review on Google** opens Google's form at `search.google.com/local/writereview?placeid=<google_place_id>`. It needs the Place ID, because the stored `google_maps_url` is a `?cid=` link that cannot open the form.

## The Google mark

The Google mark is Google's own four-colour G, never recoloured (`packages/place-profile/src/components/BrandLogos.tsx`). On the header's channel row and the reviews privacy line it sits on a white tile with a black border, the same size and corner as the Instagram and Facebook tiles; a grey tile would read as disabled. On Location's Google Maps button it is bare.
