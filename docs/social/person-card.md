# The person card

**A page, not a floating card**: a feed row's face or sentence pushes `/social/person` (`app/social/person.tsx`, `features/social/screens/person-screen.tsx`). It is a member's screen: a signed-out visitor is asked to sign in first (MESITA-5511). No member id reaches the app, so the page asks `consumer-person-get` for the member behind the event it was opened from (`place_id`, `kind`, `at`; MESITA-2609).

## What it shows

- **Who:** a 64pt face (the photo, else the sex's colour with the age, else a grey circle; the feed's own rule) beside the first name. A Public adult with a shown Instagram adds the **@handle** and its mark, Verified ✓ or Not verified ? ([Identity › Instagram on the account](../identity/instagram.md)); the handle is a link that opens the account on Instagram. No follower count, no Plan, never the phone.
- **Their history, as Instagram's profile grid** (MESITA-2854, MESITA-2951): two tabs, **Views** and **Likes**, the lit one ink with a thin bar under it; the page opens on Views. Under them, three square tiles a row, 2pt apart: each tile is the place's photo (a grey tile for a Google-only place or one with no photo), its name at the foot, and a door to the place. **One tile per place per tab**, at its newest time: a place both viewed and liked shows in both tabs. Every place, not only near the guest, newest first.
- **Paging** (MESITA-3212, MESITA-5389): the first read carries every event but only the first 12 places of each verb with a card (`first`); **Show more** asks for the next 12 cards by id (`{ fill: [place ids] }`, at most 24 a call). A place missing from the answer is no longer listed and drops out; a failed read says so and keeps the button.
- An empty tab reads "No views yet" or "No likes yet". A member who is gone reads a short line instead of the card.
- **Report** and **Block** sit at the foot ([Block and report](block-and-report.md)).

## Who the card names

The card follows the same privacy rule as the feed (`consumer_social_level`, [Privacy levels](privacy-levels.md)): a Private member, a minor or a member with no birth year never answers. A view carries the handle like a like (MESITA-3051): the handle comes only through `place_shown_handle`. The server reads the member's history with `place_activity_history_by` (`_shared/social/person-card.ts`) and the proof through `withInstagramProof`.

**History.** The web guest app drew a centred identity card that floated over the feed with no animation, Class and Plan boxes, and an "Open Instagram" link; it went with the web app (MESITA-6289), and Class with VIP (MESITA-5446).
