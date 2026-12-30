# The person card

The person card is one member's page: who they are, as far as their privacy level allows, and every place they viewed or liked, laid out like an Instagram profile grid. A guest opens it by tapping the face or sentence of a feed row; [a private like](privacy-levels.md#a-private-like) opens none. It is for members only: a signed-out visitor is asked to sign in first. The app never holds a member id, so the card asks the server for "the member behind this event" (`place_id`, `kind`, `at`) through `consumer-person-get`.

The route is `/social/person` (`apps/mobile/consumer/src/app/social/person.tsx`); the screen is `features/social/screens/person-screen.tsx`. It is a full page pushed on the stack, not a floating card.

## What it shows

The page is white and the places carry it (Pato, MESITA-7140). The header has Back and, for a member, a flag that opens the report page; it says no title, because the name is on the page.

- **Who:** an 84pt face beside the first name in large type. The face follows the feed's rule: the photo (only a Public adult with Instagram has one here), else the age in the sex's colour, else a grey circle. A Public adult with a shared Instagram also shows the **@handle** under the name with its mark, Verified ✓ or Not verified ?, as a link that opens the account on Instagram ([Instagram, for Social](instagram-for-social.md)). Never a follower count, a Plan or a phone number.
- **Their history:** two pills, **Views** and **Likes**, each with its number of places; the lit one is black, and the page opens on Views. Below, each place is the same card Home and Me › Liked draw, with its facts, Reserve, Discounts, like and share, all working. The page never says when they viewed or liked a place. There is **one card per place per tab**, newest first, so a place both viewed and liked appears in both tabs. Every place counts, not only those near the guest.
- **Empty tabs** read "No views yet" or "No likes yet".
- **Report** is the only action on the person ([Block and report](block-and-report.md)); the app has no Block button (Pato, 2026-12-16).

On the phone the Social screens (`features/social/screens/`: the feed, this card, the report page) wear the design system (MESITA-7623): every corner, gap and fade is a token, faces and radios are capsules, the report note's field 12, and the two history pills the system's 50-tall button.

## Paging

The first read returns every event (up to 200) but place cards only for the first 12 places of each tab (`first`). **Show more** asks for the next 12 cards by id (`{ fill: [place ids] }`, at most 24 per call). A place the server no longer lists drops out of the grid. A failed read says so and keeps the button.

## When there is no card

The server answers `person: null`, and the page shows a short line instead of the card, when:

- the member is deleted or Private (minors and members with no year of birth included);
- the viewer is Private, so sees nobody ([Privacy levels](privacy-levels.md));
- a block stands between the two, either way;
- no event matches the place, kind and time sent.

## How the server finds the member

The SQL reader `place_activity_history_by` matches the event: a view in `place_events`, a like in `place_activity` (never a quiet one), by place and exact time. It finds that member, checks they are not Private or deleted, and returns their every view and like, newest first; the photo, handle and follower count come back only at the `instagram` level. `_shared/social/person-card.ts` adds the viewer's standing, the block check (`isBlockedBetween`), the proof mark (`withInstagramProof`) and the place cards (guest-visible places only).
