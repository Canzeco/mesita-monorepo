# Events and who hears them

Every event kind, who sends it and which screens listen, topic by topic. The guest's topic carries `reservation`, `balance`, `purchase` and `notification`; the place's topic carries `voucher`, `payment`, `bill`, `gift` and `reservation`; the feed topic carries `feed`. All three are behind the `realtime` flag, which is off, so today every screen below runs on its fallback read. The bill topic has its own page: [The bill topic](bill-topic.md).

## The guest's topic, `user:<auth user id>`

### `reservation`

- **Sent by** the reservation write door (`_shared/reservations/reservation-doc.ts`; every write goes through `reservation_write`): `{ kind: "reservation", id }` to the ticket's guest once a write lands that changes what the guest sees. That is the stored status, the booking call starting or ending (`attempts_state`; Calling is a call on the line), the table's time, the place's offer, or a change the place asked for. A write whose guards failed, or one that touches only claims, call logs, counters or notes, sends nothing.
- **Heard by** `useReservationsLive` (`apps/mobile/shared/src/features/reservations/live.ts`), mounted once in the root layout. Each event, or a resync, drops every cached `reservations` read, so Me › Reservations, an open reservation and the reserve screen re-read `consumer-reservations-list`.
- **Fallback.** A reservation waiting on the place is read every 10 seconds (`BOOKING_POLL_MS`, `features/reservations/queries.ts`); the timer stops while the channel is joined.

### `balance` and `purchase`

- **Sent by** the database, so every money writer is covered without a call per writer (migration `20270126092400_realtime_guest_balance.sql`). `internal.realtime_tell_guest(consumer, kind, id)` sends on the guest's topic, only while `internal.realtime_flag_on()` is true, and never raises. The trigger reads the flag before opening its exception block, so with the flag off a `wallet_entries` insert opens no subtransaction.
  - `{ kind: "balance", id: <place id> }`: once per guest and place for every statement that writes `wallet_entries` rows (a voucher credited, a gift sent or received, a refund, a payment), and when the settle cron writes a `credit_ready` notification, because Pending credit turning Available writes no entry.
  - `{ kind: "purchase", id: <purchase id> }`: whenever a `wallet_purchases` status changes (paid, failed, expired, under review, refunded).
- **Heard by**
  - `useWalletLive` (`features/wallet/live.ts`), mounted once in the root layout: a burst of `balance` events becomes one wallet re-read 300 ms later.
  - The place screen's money read (`usePlaceMoney`, `features/place/queries.ts`): re-reads on a `balance` event for its own place, or a resync.
  - Buy credits (`features/pay/screens/buy-screen.tsx`): ends its wait for a purchase at once on that purchase's `purchase` event, a `balance` event for its place, a resync, or the channel joining or dropping. Only the server's answer ends the wait.
- **Fallback.** Buy credits reads its purchase every 2 seconds (`POLL_MS`), or every 10 (`LIVE_POLL_MS`) while the channel is joined, for up to a minute (`POLL_FOR_MS`); "Still confirming" shows by 60 seconds. The Pay Bill Prepay line (`features/pay/screens/prepay-line.tsx`, through `use-bill-offer.ts`) does not listen: while a Prepay processes it reads the purchase every 5 seconds (`POLL_MS`, `features/pay/bill-offer.ts`).

### `notification`

- **Sent by** the database, so every writer of a `consumer_notifications` row is covered, in TypeScript or SQL, including any added later. The statement-level AFTER INSERT trigger `consumer_notifications_realtime_badge` calls `internal.realtime_announce_notification()` (migration `20270126092500_realtime_notification_badge.sql`), which sends `{ kind: "notification", id: <notification id> }` through `internal.realtime_tell_guest`. Each guest gets one event per statement, carrying one of their new rows' ids; an insert that writes no row (a repeated key) sends nothing. The event names no notification type, amount or text.
- **Heard by** `useMeNews` (`features/notifications/seen.ts`): a burst is one re-read of the notices 300 ms later, shared by every reader of one query client. The bar's bubble is the sum of the red counts on Me's cells ([Read and unread](../notifications/me-notifications.md#read-and-unread)).
- **Fallback.** The notices' normal read; nothing is heard with the flag off, signed out or the socket away.

## The place's topic, `place:<place id>`

- **Sent by** Edge Functions through `tellPlace(admin, kind, id, placeId?)` and `tellPlaces(admin, kind, places)` (`_shared/business/place-live.ts`), which call `publishToPlace`. A replay or a refused write sends nothing.
  - `voucher`: a voucher credited (`wallet.ts`, `purchase-pi.ts`, Connect `checkout.session.completed` in `connect-event-dispatch.ts`) or refunded in Stripe (Connect `charge.refunded`).
  - `payment`: a wallet payment newly paid, through `settlePaidPayment` (`_shared/bills/settle-payment.ts`), which every paid path goes through (Connect `checkout.session.completed` and `payment_intent.succeeded`, the settle cron, the guest's payment poll), or refunded.
  - `bill`: a bill opened (`service-bill-open`), received or paid (`close-bill.ts`; `business-cash-receive` on a new receipt), a guest's new accept, decline or not-mine (`placeHears` in `guest-bill.ts`), or ended (`endTicket`). The bill sweep (`runBillsSweep`, `sweep-cron.ts`) collects the places of every ticket it ends and calls `tellPlaces` once per run: each place gets one `{ kind: "bill" }` with no id.
  - `gift`: a credit link sent (`gift-send.ts`), claimed (`gift-claim.ts`) or taken back (`gift-take-back.ts`).
  - `reservation`: a guest's new booking (`reservation-book.ts`, after `reservation_insert_capped`) and every write through the reservation door that touches what the guest sees (`reservation-doc.ts` tells the guest and the place together).
- **Heard by the web Business console** (`apps/web-business`). `places/[id]/layout.tsx` mounts `<PlaceLive>` once, only when the identity read says `realtime` is on, with one channel for the open place, closed when the owner leaves the place (`lib/realtime/place-channel.tsx`). Monitor, Bills and Customers listen through `usePlaceEvent`. `LiveRefresh` calls `router.refresh` once per burst, or when a hidden tab comes back. `useLivePage` merges the new first page in place, keeps rows already loaded with Older, and highlights new rows for 4 seconds (`lib/realtime/live-page.ts`, `live-merge.ts`).
- **Heard by the phone's Business side.** `useLivePlace` (`apps/mobile/shared/src/lib/realtime/use-live-place.ts`) holds one channel on the place's topic, on the app's one socket, while a Monitor list or Customers is on screen, the app is in front and the business identity's `flags.realtime` is on. Back in front or back on the page, it rejoins and re-reads once. `useLiveRefresh` (`features/business/monitor/live.ts`) gathers a burst for 600 ms into one re-read through the list's Edge Function, keeps the filter, the scroll and the loaded rows, and tints a new row for 4 seconds.
- Views, Rewards and Payouts do not listen.

## The feed topic, `feed:all`

- **Sent by** the database (migration `20270126091800_realtime_feed_topic.sql`). The trigger `place_activity_to_feed` on `place_activity` calls `internal.place_activity_announce_feed()`, which sends `{ kind: "feed", id: <place id> }` through `internal.realtime_feed_send`. It fires only for a like the feed shows with its member: kind `saved`, not quiet, by a member who is not deleted and whose social level is not private (the test guest and minors count as private). [A private like](../social/privacy-levels.md#a-private-like) shows in the feed but is never announced: the event would tell its time. An update fires only for a re-like (the like's time moves) or a quiet like made loud; views never fire. It sends only while the `realtime` flag is on and never fails the like. The event names no person.
- **Who may hear it.** Any `authenticated` user. That would include a Supabase anonymous sign-in if the app ever used one, which would learn only a place id and a time.
- **Heard by** `useLiveFeed(handler, on)` (`apps/mobile/shared/src/lib/realtime/hooks.ts`), on Home › Social and a place's Social tab, through a second channel on the same socket held only while a feed is on screen. A `feed` event adds one to the "N new posts" count only when the feed would show it (`countsAsNew`, `features/social/new-posts.ts`). The list never moves by itself; a tap, a pull or scrolling back to the top loads the posts. What the feed shows is in [Social](../social/the-feed.md).
- **Fallback.** While `feed:all` is not joined, Home › Social reads the list every 30 seconds (`LIVE_MS`, `features/social/screens/feed-screen.tsx`); joined, nothing reads on a timer. The feed channel has no 5-minute safety read, because a re-read would move the list. With no partition for today, an announcement is lost to a warning while the channel still reads as joined.
