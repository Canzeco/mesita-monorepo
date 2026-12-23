# Rewards: the owner's side

> Part of [Rewards](README.md).

What Business › Rewards reads and saves, the sheet a place prints, and how a visit's reward part reaches Activity › Visits. The functions are built; the page itself is not yet (MESITA-7708).

## Settings, numbers, members

`business-rewards-get` answers the settings, the four numbers, the address the printed QR points at, and whether the card carries "Powered by Mesita". `business-rewards-members-list` answers the members, newest activity first, 100 a page, each a first name and one initial. Anyone on the place's team reads both.

`business-rewards-save` is for everyone but a viewer, and it replaces the whole row, so the page always sends every field. With the `updated_at` the page read, it saves only if nobody saved since; without it the last save wins. The stamp is text, sent back unchanged.

A place that never saved reads as off, 5 visits, no line, notice on.

## The printed sheet

`business-rewards-sheet-get` takes `place_id` and `language` (`en` or `es`) and answers the sheet as a PDF (`pdf`, base64, with a `file_name`) and the QR alone as an SVG (`svg`). Anyone on the place's team gets it: everything on it is public. The drawing is `_shared/rewards/sheet.ts`: one Letter page, the place's name, one QR 8 cm wide, and "Powered by Mesita" unless Premier removes it. It is drawn on each call and stored nowhere.

- **It never says the number of visits or the reward** (Pato, 2026-12-22), so the paper stays right when the owner changes them.
- **Its address is permanent.** The QR is `https://rewards.mesita.ai/<place id>`, and paper cannot be changed: that address must keep opening the place's card for as long as Mesita runs.
- An accent the font lacks is dropped and the letter stays (Phở prints as Pho). An emoji, or a script the font does not have, is left out, so a name written only in one prints no name.

## A visit's reward part, in Activity

`business-place-monitor-list` answers it for `kind: "visits"` when the client sends `rewards: true` and Rewards is on at the place. The answer then says `rewards: true`, and every row's `payload.reward` is null or:

```
{ "visits": 3, "full": false, "given": false }
```

- **Where it sits.** One scan day is one reward part. It is on the first bill that guest paid that day, on the place's calendar; with no paid bill that day it is a row of its own, `status: "reward"`, with the scan's id and time and no money. Two bills in one day are two rows, and only the first carries the reward.
- **`visits`** is the count after that day's scan, or null on a day when only a full card was given.
- **`part: "reward"` or `"bill"`** keeps the visits with that part. A visit with both is in each. A filtered list answers no numbers.
- **The numbers on top count bills,** as before: a reward adds nothing to Visits, Bills or Tips.

A switch that cannot be read is 503 `try_again`, never a list with its rewards missing. A client that does not send `rewards` gets the list exactly as it was. The rule is SQL, `place_monitor_list`, read before the paging so a part never moves between pages.

## Test places in Business

`business-identity-get` answers `rewards_test_places`: which of the places the caller runs are on the [list of test places](doors.md#test-places) (every listed place, for Mesita staff). Business shows Rewards at those while the switch is off.
