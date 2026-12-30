# Rewards: the owner's side

> Part of [Rewards](README.md).

The Loyalty page of Mesita Business, what it reads and saves, the sheet a place prints, and the list of what happened, on Activity › Bills. The web (`components/rewards/`) and the phone (`features/business/rewards/`) are twins. The page is named **Loyalty** in the menu and in its own words ("Turn on Loyalty", "Loyalty is on"); the product, the capability, the addresses and the functions keep the name Rewards.

## The page

**Loyalty** is a page of its own, apart from Partner (Pato, 2026-12-27, MESITA-8091: "there will be no stamps" for now). It exists only while Mesita's Rewards switch is on, or at a [test place](doors.md#test-places): there its row sits in the menu right after Partner and its bar reads **Preview · Stamps · QR**, and `/rewards` alone opens Stamps. Anywhere else, which today is every place in production, there is no row, the web's address is a 404 and the phone's opens Customers. Nothing was deleted: the pages, the functions and the tables wait for the switch.

The sub-pages:

- **Preview** (`/rewards/preview`) is the saved card as a guest sees it, and one link to Stamps. A card never saved says so and offers to turn it on.
- **Stamps** (`/rewards/card`, Card until MESITA-8038; the address stays) is everything below: the switch, the numbers, the reward, and the members.
- **Notifications** (`/rewards/notifications`), only while the flag `place_notices` is on: one line to the guests who hold the card, and what was sent ([A place's notification](../notifications/place-notices.md)).
- **QR** (`/rewards/qr`) is the sheet the place prints. It is Loyalty's and not Prepaid Vouchers': the printed code opens the place's visits card and nothing else, and the function that draws it refuses while Rewards is off.

What the place sells, the voucher switches, was this page's Vouchers sub-page for two days (MESITA-8038). It is Partner › **Prepaid Vouchers** now, at the same address, `/payments/manage` ([Payments](../business-app/payments.md)).

There is no Design page yet: the card has nothing to design, since it takes the place's name and photo from Profile. It comes when the card has a look of its own to choose.

**Card, before the first save:** one panel. The card as guests see it, 5 · 8 · 10 (starting on 5), the optional reward with its count of 60 characters, and one button, Turn on Loyalty. After it, the page says to print the QR and links to it.

**Card, after:** the switch and what it means now; the four numbers, each with one line; the settings; the members.

- **Two writes, never mixed.** The switch saves at once, with the reward last saved, so it never sends a draft. The reward is a draft the save bar keeps. A failed save keeps the draft and says why.
- **Leaving with an unsaved draft asks first.** On the web any other page drops the draft (`lib/use-leave-guard.ts`), so every link and Back ask. The phone keeps it between menu pages, as Profile's, and asks when the place is left.
- **Someone else saved meanwhile** (`stale`): the page reads their settings again and keeps what was typed, so the next save is a choice made over theirs. After a save whose answer was lost it reads them too, and says saved when they are what was sent.
- **Off with full cards not given yet,** the page says how many are still owed (filled minus given).
- **Members** say a name or "Guest", the count, the last visit's day and Full. The line over them says any phone can count a visit, so staff look at the card before giving.
- A viewer sees all of it and changes nothing.

**QR** shows the code, a choice of English or Spanish that starts in the owner's language, and one main action: Download PDF on the web, Share PDF on the phone. It says never to print the QR under 3 cm. While the card is off it warns that a scan gets no card. Neither the page nor the paper says the number or the reward.

## Settings, numbers, members

`business-rewards-get` answers the settings, the four numbers, the address the printed QR points at, and whether the card carries "Powered by Mesita". `business-rewards-members-list` answers the members, newest activity first, 100 a page, each a first name and one initial. Anyone on the place's team reads both.

`business-rewards-save` is for everyone but a viewer, and it replaces the whole row, so the page always sends every field. With the `updated_at` the page read, it saves only if nobody saved since; a page that read a card never saved sends null, and hears `stale` if a teammate made one meanwhile; with no `updated_at` at all the last save wins. The stamp is text, sent back unchanged.

A place that never saved reads as off, 5 visits, no line, notice on.

## The printed sheet

`business-rewards-sheet-get` takes `place_id` and `language` (`en` or `es`) and answers the sheet as a PDF (`pdf`, base64, with a `file_name`) and the QR alone as an SVG (`svg`). Anyone on the place's team gets it: everything on it is public. The drawing is `_shared/rewards/sheet.ts`: one Letter page, the place's name, one QR 8 cm wide, and "Powered by Mesita" unless Premier removes it. It is drawn on each call and stored nowhere.

- **It never says the number of visits or the reward** (Pato, 2026-12-22), so the paper stays right when the owner changes the reward.
- **Its address is permanent.** The QR is `https://rewards.mesita.ai/<place id>`, and paper cannot be changed: that address must keep opening the place's card for as long as Mesita runs.
- An accent the font lacks is dropped and the letter stays (Phở prints as Pho). An emoji, or a script the font does not have, is left out, so a name written only in one prints no name.

## What happened, in Activity

**Activity › Bills** is one row a visit (MESITA-8065). Where Rewards is on, each row says what the visit did on the guest's card: the count it reached of the number that fills it, **Story** when a story gave a second stamp, and **Reward given** or **Card full**. A stamp on a day the guest paid no bill is a row of its own, status **No bill**. The page's count is then of the rows shown, since the server's number counts bills. A guest who joined is not a visit and has no row; the second export on the page (Rewards) still holds every card event. A place with Rewards and no bills sees the card's own list instead.

`business-rewards-events-list` answers that list and that export to anyone on the place's team, one row an event, newest first, 50 a page:

```
{ "id": 812, "at": "…", "name": "Ana L.", "event": "visit", "visits": 4, "visits_to_fill": 7 }
```

- **`event`** is `joined`, `visit` (counted) or `given`. A card that fills is the row of its last visit, 7 of 7, and a guest who leaves is not listed.
- **`visits` of `visits_to_fill`** is the card as it was after the event. `visits_to_fill` is not kept on the event: for the card's cycle of today it is the card's own; for an older one, the count it was given at.
- **Who:** the guest's first name and one initial, as in Members, with no photo, no number and no link to Customers or Bills. A scan does not record which waiter made it, so no row says one.
- **Period, `next` and `total`** work as on the other Activity lists. Rewards needs no Merchant account, so the page is not behind the Payments lock. Off at the place, it answers 404 `not_available`; a switch that cannot be read is 503 `try_again`.

## Test places in Business

`business-identity-get` answers `rewards_test_places`: which of the places the caller runs are on the [list of test places](doors.md#test-places) (every listed place, for Mesita staff). Business shows Loyalty at those while the switch is off.
