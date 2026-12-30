# The likes preview on place cards

A Mesita place card on the phone's Home and on Search's map opens with who likes the place: up to three faces and a sentence like "Ana and 7,012 others like this". The three faces are the place's three newest likes, stored per place, and sent by `consumer-catalog-list` (Home) and `consumer-places-list` (Search's map, MESITA-8205).

## What the card shows

It is `apps/mobile/shared/src/features/discovery/components/likes-head.tsx`, on the phone only; mesita.ai shows no people. The sentence rule is `likesSentence` (`packages/place-profile/src/lib/likes.ts`), with the words in the app's `home.likes.*` catalog keys.

- **No shown likes:** no head. The same when every member in the stored three has since gone Private or closed their account. Google-only cards never show it. Me › Liked and a person's page draw the card without it.
- **One like:** one face and "Ana likes this".
- **Two:** two faces and "Ana and 1 other like this".
- **Three or more:** three faces and "Ana and 7,012 others like this". The number is the place's stored total of shown likes minus the named member, grouped the language's way.
- **The name** is the first name of the newest liker, the first face. No other name, no last name, no handle and no follower count is ever shown or sent. If the lead gave no first name, the faces stand beside "Liked by 12 people".
- **A face** is the member's photo, else their initials (first letters of first and last name) in a soft pink, green or blue disc of the same size, else the default no-photo face; never the age-and-sex disc. Faces come in the server's order; the app never sorts or filters them.
- **Layout:** the top of the card (`features/discovery/components/place-card.tsx`): faces of 40, 34 on the map, the name large, and the rest of the sentence under it, cut after the name in every language. Like and Share stand at the right. The words truncate; the faces keep their size. Its accessible label is the sentence, or "Liked by N people" when there is no lead name. It is a label, not a link: a tap opens the place.

## Which three

The three newest shown likes (kind `saved`, not quiet, by a member who is not deleted and not Private), newest first; ties go by member id. Nothing else counts: a photo or a follower count moves no one up. There is no setting (Pato, 2026-12-18, MESITA-7428): Mesita never reads follower counts from Instagram, so ranking by followers changed nothing.

## Stored, refreshed, filtered

- **Stored, never computed per card.** `place_like_preview` holds each place's newest three. A trigger recomputes a place's row when a like there is written, removed, turned quiet or loud; a view changes nothing. A row older than 15 minutes is recomputed when Home asks for it, so a member who turned Public takes their seat within 15 minutes.
- **Privacy is checked twice:** when the three are picked and again on every read, so a member who went Private or closed their account is never returned. Until the next refresh that place shows fewer faces.
- **Blocks are per viewer.** `consumer-catalog-list` is open to everyone. When the request carries a valid session, it passes the viewer's id, and a liker the viewer blocked, or who blocked the viewer, is dropped; the lead's name then comes from the first face still shown. The stored row is the same for everyone, so one viewer's blocks never change what another sees. A signed-out visitor, or an expired session (read as signed out, never refused), gets the unfiltered three from Home's catalog. `consumer-places-list` sends likes only to a signed-in member: mesita.ai calls it too and shows no people, so a visitor's answer has no `likes` and costs no read.
- **A failed read** ships `likes: null` for every card; the list still loads.

The tables and SQL behind it are in [Where the data lives](where-the-data-lives.md).
