# Admin

Admin (`/places/<id>/admin`) is a place's staff page inside Mesita Business: the menu's last row, for Mesita staff only. Staff also reach it from the admin console's Single Place and Multiple Places ([Admins](../admins/README.md)). It shows the place's internal state and runs the writes only Mesita may make. The page shows no amounts.

## Who sees it

The data is staff-only at the source: `business-place-get` adds the internal fields (scores, prompts, enrichment detail) only for a super-admin and answers `scores: null` to owners and editors, and every door the page writes through refuses anyone else. An owner who opens the address is sent to Profile rather than a 404, so the menu does not forget their place. `/internal`, `/admin` and `/places/<id>/internal` redirect (to Places and to this page).

## The cards

One masonry, one column, two from `lg` (`AdminSection.tsx`), in this order:

- **Scores**: the place's discovery scores and their context.
- **Profile States** (`StateCard.tsx`): Created · Pulsing · Enriching · Enriched · Premier · Disabled, read-only.
- **Place States** (`PlaceStatesCard.tsx`): Owned (a live owner seat), Stripe, reservations and the payment states. What the states mean is [Atlas](../atlas/README.md).
- **Special actions** (`SpecialActionsCard.tsx`): the five staff writes, one button each:
  - **Enrich**: the whole Enricher run (`business-place-enrich`), confirmed first.
  - **Fast Update**: Google's facts, never the photos, pinned fields kept (`business-place-google-update`).
  - **Deep Update**: Google stars, the review list, Instagram and Facebook followers (`admin-place-reviews-reload`).
  - **Enable** and **Disable**: whether guests see the place (`business-place-listed-set`); Disable is confirmed.
  Fast and Deep Update also run by themselves every N views, Deep far less often, as set in the admin console; a Profile save that changes the Instagram or Facebook link starts a reviews update too. How updates work is [Updation](../updation/README.md).
- **Links Found** (`LinksFoundCard.tsx`): Google, Instagram, Facebook, Foursquare, Uber Eats, OpenTable, website and WhatsApp, each found or not.
- **Foursquare**: what Foursquare says about the matched place, and when it was read.
- **Visiting hours**: when guests come, hour by hour, in Rush units, which feed Timing in Discovery ([Discovery](../discovery/README.md)). A place with no hours says it is closed all the time.
- **Verification**: the place's waiting claim requests and reports from the claim window, with a count. Each request shows the name with a role box, the date asked, the contact, a WhatsApp link and the guest's note, then a note back and **Approve** / **Reject** (`business-verifications-list`, `business-verification-decide`). How claims are proved is [Verifications](../verifications/README.md).
- **Team**: the same card as General's, plus staff's **Revoke** of the owner (`business-verification-decide` with `revoke`; the oldest live editor, or a named one, is promoted). See [Managers](../managers/README.md).
- **Embedding** and **Metadata**: the place's vectors, ids and audit fields.

The page loads the place and the verification queue together; a failed queue read is an inline alert with Try again.
