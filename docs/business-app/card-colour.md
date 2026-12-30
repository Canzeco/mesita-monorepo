# The colour of a place's card

Each place's card, the one a guest keeps in Mesita, is drawn on one of eight light colours: pink, peach, yellow, green, teal, blue, lilac or grey (Pato, 2026-12-28, MESITA-8097).

- **Who picks it.** Until the place is claimed, the build does, from its first photo ([Images](../enrichment/ladder-images.md)). Once it is claimed, only its owner or Mesita staff, in Business › Prepaid Vouchers (the phone's Prepaid) › **Your card**, on the web (`payments/CardColorCard.tsx`) and the phone (`payments/card-color-box.tsx`): a preview of the card and eight circles. A tap saves at once; a save that fails puts the old colour back and says why. Editors and viewers see it and cannot change it.
- **What is stored.** `place_settings.card_color`, a key of the list and never a hex; a CHECK refuses any other. The list is `CARD_COLORS` (`packages/place-profile/src/lib/card-colors.ts`), copied to the server and the phone by `deno task sync-shared`. The hex of each key is the design system's `place-card-<key>` token. No colour, or one an app does not know, is drawn pink.
- **The door.** `business-payment-set` with `{ place_id, card_color }` answers `{ ok, card_color }`; another value is 400 `unknown_color`. `business-payments-get` sends `card` (the colour, the name and the photo).
- **Where guests see it.** `card_color` is on each row of `consumer-my-places-list` and on each place of `consumer-wallet-get`: Mesita Wallet's Wallet, Mesita's stack of cards in Pay and the place's card page.
- **The places that existed** on the day got one by a fixed rule on their id.
