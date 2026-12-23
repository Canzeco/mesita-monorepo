# Rewards: the owner's side

> Part of [Rewards](README.md).

The Rewards page of Mesita Business, what it reads and saves, the sheet a place prints, and how a visit's reward part reaches Activity › Visits. The web (`components/rewards/`) and the phone (`features/business/rewards/`) are twins.

## The page

**Rewards** is a row of the menu after Profile, while Mesita's switch is on or at a [test place](doors.md#test-places). Anywhere else there is no row, the web's address is a 404 and the phone's opens Customers. It has two sub-pages, **Card** and **QR**. `/rewards` alone opens Card.

**Card, before the first save:** one panel. The card as guests see it, 5 · 8 · 10 (starting on 5), the optional reward with its count of 60 characters, and one button, Turn on Rewards. After it, the page says to print the QR and links to it.

**Card, after:** the switch and what it means now; the four numbers, each with one line; the settings; the members.

- **Two writes, never mixed.** The switch saves at once, with the number and reward last saved, so it never sends a draft. The number and the reward are a draft the save bar keeps. A failed save keeps the draft and says why.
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

## On Activity › Visits

What the page shows follows what the place has (MESITA-7750). The switch, or the place's test mark, decides, the same on web and phone.

| The place has | The page |
| --- | --- |
| Payments and Rewards | Every visit, with Reward and Bill after When, and the filter All · Reward · Bill |
| Rewards, Payments off | Reward visits only: no bill, no money, no filter |
| Both on, Payments never activated here, card saved | Reward visits, with the filter, whose Bill is the **Activate Payments first** panel |
| Both on, Payments never activated here, card never saved | That panel alone |
| Payments only | Bills, as before Rewards |

- **Reward** reads "Visit 3", "Visit 8 · Card full" or "Visit 8 · Reward given"; "Reward given" alone when no visit counted that day. **Bill** is the bill before its tip, "—" on a day with none; the money columns stay as they were.
- **The Visits number** still counts bills, and says so: "Bills guests paid. Reward visits are counted in Rewards".
- **Empty** reads "No visits yet.", "No reward visits yet." or "No bills yet." On a phone width both parts are label-and-value lines, and Export carries the same columns and filter.
- On the web the filter is in the address, `?show=reward` or `?show=bill`; one visit by its id has no filter.

## Test places in Business

`business-identity-get` answers `rewards_test_places`: which of the places the caller runs are on the [list of test places](doors.md#test-places) (every listed place, for Mesita staff). Business shows Rewards at those while the switch is off.
