# Rewards: the staff's scan

> Part of [Rewards](README.md).

The staff scan the guest's card with any phone's camera. It opens Mesita Service on `/card/<code>`, and **the scan itself counts the visit**, with no tap. There is no sign-in and no app, the same as Pay Bill ([Mesita Service](../pay-bill/mesita-service.md)). The page is `apps/web-service/src/app/card/`; what it may ask is [The doors](doors.md).

## What the staff see

One box: a mark, what happened, the guest's first name (or "Guest"), and N of M.

| What happened | Box | Button |
| --- | --- | --- |
| Visit counted | ink, a check | none |
| Today's visit is counted | grey | none |
| The reward was given earlier today: the new card counts from tomorrow | grey | none |
| Card full, on the scan that fills it and on every later one | pink, a gift | **Given** |
| Reward given, with the new card's 0 of N | ink, a check | none |
| Already given, with the time: don't give it again | grey | none |
| Rewards are paused · the place's card is off · the guest left | grey | none |
| That card doesn't scan · scan it again · too many scans · Rewards isn't ready | plain page | none |
| No connection · a fault | plain page | Try again |

No box is green: green is a bought voucher and a paid bill. "Given" and "Try again" stay English, like every button of Mesita Service. The rest follows the phone's language.

A full card shows the reward the owner wrote. With none written it says to ask the owner. The staff may give it now or on a later visit.

## What the page never does

- **It never counts before it is seen.** A browser that loads the page ahead, hidden, asks nothing until it is on screen.
- **A reload never counts.** After an answer the code leaves the address bar, so a reloaded or reopened tab lands on `/card`, which says to scan again. After a lost connection or a fault the code stays, so Try again and a reload both work. Asking twice is safe: a visit counts once a day.
- **It never gives the wrong card.** Given sends the cycle the scan showed. A lost answer leaves the full card and its button standing, and pressing again hears the same "Reward given".
- **It never passes the code on.** `/card/*` answers with `no-referrer` and `no-store`.

The browser keeps one random number, the `scanner_id`, and sends it with both calls. Where storage is blocked it lasts as long as the page.
