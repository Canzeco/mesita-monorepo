# Me › Notifications

Me › Notifications is the list of everything Mesita told a person, newest first, on the phone app (`/me/notifications`, `apps/mobile/shared/src/features/notifications/`). Each line is one `consumer_notifications` row: the place's photo and name, a sentence, and how long ago. Tapping a line opens what it is about. A red bubble on the bar adds up the red counts on Me's cells. The guest web (mesita.ai) is browse-only and has no notifications ([Guest web](../guest-web/README.md)).

## Reading the list

The screen calls `consumer-notifications-list` with `limit: 40` (the function cuts any limit to 1–100 and defaults to 100). It answers the caller's own rows of the kinds Me › Notifications renders (`CONSUMER_NOTIFICATION_KINDS` in `_shared/notifications/consumer-notification.ts`), newest first. The app keeps only the kinds it knows how to draw, so a kind the server adds before the app learns it is skipped.

**The words are the app's.** A row stores facts (`kind` and a `payload`: the place's name and photo, an outcome, an amount in cents and its currency, ids), never a sentence. The phone writes the sentence when it draws the row (`noticeSentence` in `copy.ts`), from its own catalogue in the app's language, so switching language in Settings rewrites every row without a reload. The push carries its own copy of the sentence, from the server's catalogue ([Notifications and push](notifications-and-push.md)).

## Where a tap goes

| Kind | Opens |
| --- | --- |
| A reservation row | The reservation's page |
| `credit_arrived`, `credit_ready` | The place's balance in Wallet |
| `credit_locked`, `refund_funded`, `refund_not_recovered`, `refund_paid`, `refund_returned` | The [Refund ticket](../tickets/refund.md); a `credit_locked` row with no refund id, the place's balance |
| `bank_changed` | Me › Contact us |
| `commerce_ended` | Business › the place's Payments page, in the Mesita Business app or on its web |
| `guarantor_debt` | Me › Guarantor, with the debt of that Partner account |
| `bill_paid` | The visit's ticket; without a visit id, Tickets › Bills |
| `ticket_ended` | Pay's QR code |
| `bids_open` | Buy Credits while bids are off, as today; Send a bid when they are on |
| `place_notice` | The place's profile. Nothing writes this kind now (MESITA-8196); the phone still draws an old row |
| `place_reported` | Business › Places, where the place's row holds **We're open** ([Signals](../closure/signals.md#telling-the-owner)) |

A tapped push opens Me › Notifications, from a running app or a cold start (`useOpenTappedPush`); a bid push to a place's team opens Business › Activity › Bids on that bid instead, and a `bids_open` push opens Buy Credits, or Send a bid when bids are on (`tappedPushPath`).

## Read and unread

There is no read flag on the server. Each phone keeps one mark per signed-in person: the time of the newest row Notifications last showed (`mesita.notifications-seen-at:<guest id>`, `seen.ts`). The Notifications cell counts rows newer than the mark; with no mark yet, every row counts. Opening Notifications moves the mark forward, never back. The next account on the same phone starts its own mark, and a second phone has its own.

**The bubble is live.** An `AFTER INSERT` trigger on `consumer_notifications` (`internal.realtime_announce_notification`) tells the person's Realtime channel `{ kind: "notification", id }`, and the app re-reads the list once per burst of events (300 ms). This needs the `realtime` flag on; with it off, or the socket away, the count updates on the next read ([Realtime](../realtime/README.md)).

**News by page** (MESITA-7256). Me's Reservations and Tickets cells count their own unseen rows, by kind (`AREA` in `seen.ts`): `reservation` for Reservations; credits, bids, bills and refunds for Tickets. `bids_open` belongs to neither: it counts only on Notifications. Each keeps its own mark, which opening that page moves; opening Notifications clears all three. **The bar's bubble is the sum of the three counts** (`useMeNews`; Pato, 2026-12-18, MESITA-7387), so one reservation notice, shown on Reservations and on Notifications, reads 2.

## Asking for permission

The phone's system prompt has one button, **Allow notifications** (`components/allow-push.tsx`, `askForPush`), in two places: on Notifications, and on Reserve and a reservation the place has not answered, whose news comes as a notification ([The Reserve page](../reservations/reserve-page.md)). Nothing else ever shows it, so a person who said no is not asked on every launch. Once the phone can no longer ask, the button becomes a line and a button to the phone's Settings. When notifications are on, the app registers this phone's token without a tap ([Notifications and push](notifications-and-push.md)).

## How long rows last

Rows have no expiry: they stay until the account is deleted, when `consumer_notifications`, `consumer_push_tokens` and the rest of the person's personal rows go with it (`_shared/consumers/delete-history-free.ts`; [Consumers](../consumers/README.md)). A row's push record (`consumer_push_sends`) is deleted with its row. The list shows the newest 40.
