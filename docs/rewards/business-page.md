# Rewards: the owner's side

> Part of [Rewards](README.md).

What Mesita Business reads and saves for a place's visits card. **There is no page**: Loyalty (Preview, Stamps, Notifications, QR) and the stamps in Activity › Bills left the web and the phone app with MESITA-8190, and the QR a place prints is [Partner › QR](../business-app/payments.md#qr), with another address. The five functions below are still deployed, answer 404 `not_available` because [Rewards is off for good](README.md), and go with MESITA-8169.

The old addresses open a page that exists: `/rewards/qr` opens Partner › QR, any other `/rewards` address Partner, and `/activity/rewards` Activity › Bills. The phone app opens Payments and Bills.

## Settings, numbers, members

`business-rewards-get` answers the settings, the four numbers, the address the printed QR points at, and whether the card carries "Powered by Mesita". `business-rewards-members-list` answers the members, newest activity first, 100 a page, each a first name and one initial. Anyone on the place's team reads both.

`business-rewards-save` is for everyone but a viewer, and it replaces the whole row, so the page always sends every field. With the `updated_at` the page read, it saves only if nobody saved since; a page that read a card never saved sends null, and hears `stale` if a teammate made one meanwhile; with no `updated_at` at all the last save wins. The stamp is text, sent back unchanged.

A place that never saved reads as off, 5 visits, no line, notice on.

## The printed sheet

`business-rewards-sheet-get` takes `place_id` and `language` (`en` or `es`) and answers the sheet as a PDF (`pdf`, base64, with a `file_name`) and the QR alone as an SVG (`svg`). Anyone on the place's team gets it: everything on it is public. The drawing is `_shared/rewards/sheet.ts`: one Letter page, the place's name, one QR 8 cm wide, and "Powered by Mesita" unless Premier removes it. It is drawn on each call and stored nowhere.

- **Its address is permanent.** The QR on that paper is `https://rewards.mesita.ai/<place id>`, and paper cannot be changed: that address [forwards to the place's page on mesita.ai](../guest-web/links.md#the-old-host-rewardsmesitaai) for as long as Mesita runs.
- An accent the font lacks is dropped and the letter stays (Phở prints as Pho). An emoji, or a script the font does not have, is left out, so a name written only in one prints no name.

## What happened on the cards

`business-rewards-events-list` answers the card events to anyone on the place's team, one row an event, newest first, 50 a page:

```
{ "id": 812, "at": "…", "name": "Ana L.", "event": "visit", "visits": 4, "visits_to_fill": 7 }
```

- **`event`** is `joined`, `visit` (counted) or `given`. A card that fills is the row of its last visit, 7 of 7, and a guest who leaves is not listed.
- **`visits` of `visits_to_fill`** is the card as it was after the event. `visits_to_fill` is not kept on the event: for the card's cycle of today it is the card's own; for an older one, the count it was given at.
- **Who:** the guest's first name and one initial, as in Members, with no photo, no number and no link to Customers or Bills. A scan does not record which waiter made it, so no row says one.
- **Period, `next` and `total`** work as on the other Activity lists. Rewards needs no Partner account, so the page is not behind the Payments lock. Rewards being off, it answers 404 `not_available`.
