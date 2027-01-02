# The bid pushes

> **Not in the MVP** (MESITA-8235): bids are [switched off](launching-bids.md). This is how they work when on.

A bid is told by phone pushes, to two people: the place's team when the bid arrives, and the guest who bid when it ends. Every one comes from the server, never from the guest's Send.

## The guest: how their bid ended

A guest sends a bid and puts the phone down. Each ending is one Me › Notifications row and one push:

| Ending | Row | English push (`_shared/notifications/push-text.ts`) |
| --- | --- | --- |
| Accepted | the won bid's `credit_arrived` row, which names `bid_id` | "{Place} · Accepted your bid. MX$2,000 in credits now, MX$800 bonus in 3 hours." (`bid.accepted`; `bid.accepted.unnamed` "A place accepted your bid. …" under "Mesita") |
| Failed: the card was declined at a place's Accept and no place was left | `bid_ended`, outcome `failed`, naming the place that tried last | "{Place} · Your card was declined, so your bid is closed. Nothing was charged." (`bid.failed`) |
| Expired: nobody accepted in 10 minutes, or every place said Not now | `bid_ended`, outcome `expired` | "Mesita · No place accepted your bid. Nothing was charged." (`bid.expired`) |

The title is the place's name where there is one; an expiry has none. When the bonus lands is the row's own `bonus_wait_minutes`, written by `waitText` ("3 hours", "1 hour", "45 minutes"), never typed, so the push can never disagree with the money. A voucher's credit push reads its wait the same way: "Bonus of MX$150 in 3 hours." A row with no wait names none. The sentences exist in en and es-MX; each device gets the guest's language, as for every push. A cancelled bid writes nothing: the guest cancelled it. A place's Not now, and a refused card that leaves the bid open for other places, write nothing either: the guest's screen shows each place's answer while the bid is live.

**One row, one push, per bid.**

- Accepted is the credit's own row and push: `wallet_notify_purchase_credited` adds `bid_id` when the purchase is a bid's (`voucher = 'bid'`), and the settler that credited it pushes it ([Accepting a bid](accepting.md)). No second row is written for the win.
- `bid_ended` is written by `wallet_bid_ended_notice`, called by the trigger `wallet_bids_ended_notice` when a bid becomes `failed` or `expired`, whoever moved it: `business-bid-accept`'s close, the minute cron `wallet_bids_expire`, the last place's Not now (`wallet_bid_decline`), or an Accept that found it past its time. The index `consumer_notifications_bid_ended_key` keeps one row per bid. A failed write is a warning and never stops the bid from ending.
- `failed` means only that the bank declined the card and no place was left to accept; a refused card with places still unanswered, and an Accept that never finished, put the bid back to live and write nothing.
- Each push is claimed on its row (`consumer_push_event_claim`), three tries at most, so whoever offers it, it goes out once.

**Who sends it.** Accepted: the credit's settler, at once. Card declined: `business-bid-accept`, at once, when its own close failed the bid. Everything else, and any of these that missed: the minute cron `cron-bid-pushes`, for the `bid_ended` rows of the last 10 minutes still unsent (`wallet_bid_guest_pushes_due`). A phone that registers later is caught up from Me › Notifications (`bidEndedCatchUp`, `creditArrivedCatchUp`).

**The switch.** The server's `bid_guest` switch turns them all off, the won bid's credit push included ([The switches](../notifications/switches.md)); it is on, and no page edits it. The rows show in Me › Notifications either way.

**A tap.** The push's `data` is `{ kind: "bid_ended", bid_id }`, or the credit's `{ kind: "credit_arrived", place_name, bid_id }`: never an amount. On the phone `tappedPushPath` opens the bid's ticket, `/tickets/bid?id=<bid>`, and so does the row in Me › Notifications.

## The team: a new bid

Each place a bid was sent to hears about it once, at the start, from the minute cron, so within a minute of Send. Tapping the push opens Business › Activity › Bids on that bid.

| When | English text |
| --- | --- |
| at the start | "New bid · 10 minutes to accept" (`bid.team_new`) |

The minutes are the bid's own time left, rounded up. The title is the place's name ("Mesita" without one). The sentence exists in en and es-MX ("Nueva oferta · 10 minutos para aceptar"); each member gets their own language. There is no reminder: a bid lives 10 minutes and its bonus never moves, so nothing changes to tell. `wallet_bid_team_stage_due` answers stage 1 for the whole life of a bid with no fall (`decay_bps_per_min` 0); the halfway and last-5-minutes stages (`bid.team_sixty`, `bid.team_last`) remain in code only for a bid of the falling bonus, and none exists.

**Who hears it.** Only the members who can accept it: the place's owner and editors, and Mesita staff on any seat of the place (a seat whose `consumer_id` is a bound `super_admins.user_id`). A viewer is never pushed: the push would bring them to an Accept that answers `viewer_only`. They still see the bid on Bids, with Accept greyed ([Accepting a bid](accepting.md#who-accepts)). Each of those seats (`place_members` with no `revoked_at`) still needs its own New bid switch on (`place_members.notify`, read by `teamSwitchesFrom` in `_shared/business/team-push.ts`); `bidRecipientsFrom` in `_shared/wallet/bid-team-push.ts` is the rule. Never the guest who bid. A person on two teams named in one bid hears it once. The console's switch `bid_team` turns them all off; it is on by default.

**Once, and never late.**

- `wallet_bid_team_pushes` holds one row per bid, place and stage.
- `wallet_bid_team_push_claim` takes a try (at most 3; a claim is held 2 minutes) only while the bid is live, before its time, sent to that place, and the stage is the one due now (`wallet_bid_team_stage_due`, in SQL only: `runBidPushes` reads the stage from `wallet_bid_team_pushes_due`).
- `wallet_bid_team_push_done` closes the row `sent`, or `no_device` when nobody on the team could be told (not retried).
- The bid is read again just before Expo is called, so nothing is pushed once the bid is accepting, accepted, expired, cancelled or failed.

The team push's `data` is `{ kind: "bid_team", place_id, bid_id }`. These pushes have no Me › Notifications row and no catch-up. On the phone, `tappedPushPath` in `apps/mobile/shared/src/features/notifications/push.ts` turns it into `/business/place/<placeId>/bids?open=<bidId>`, from a running app or a cold start; that address redirects to Activity › Bids ([Bids on the Business side](business-app.md)).

## The sender

`cron-bid-pushes`, called every minute by the pg_cron job `push-bids` through `internal.cron_http_post`. The job calls out only while the `bids` flag is on and either a bid is live or a `bid_ended` row of the last 10 minutes is still unsent; the function itself answers 200 with nothing due while the flag is off. One tick sends the teams' pushes (at most 200, `DUE_PER_TICK`), then the guest's (at most 200, `GUEST_DUE_PER_TICK`). It answers 500 only for a database or claim failure; an Expo miss releases the try for the next tick. Each tick logs `{due, sent, errors, guest}`.

**Kill switches.** The console's `bid_team` and `bid_guest` switches (read once per tick), or a forward migration with `select cron.unschedule('push-bids')`; reverting the migration file does not unschedule the job.

Code: `_shared/wallet/bid-team-push.ts`, `_shared/wallet/bid-guest-push.ts`, `_shared/wallet/credit-push.ts`, `supabase/supabase/functions/cron-bid-pushes/`; migrations `20270129204500_bid_team_pushes.sql`, `20270131210000_bid_guest_pushes.sql` (the guest's) and `20270211140000_fixed_bids.sql` (one stage for a fixed bid). Tests: `tests/database/bid_team_push_claim.test.sql`, `tests/database/bid_guest_push.test.sql`, `_shared/wallet/bid-team-push.test.ts`, `_shared/wallet/bid-guest-push.test.ts`, `_shared/wallet/credit-push.test.ts`.
