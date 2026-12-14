# The bid pushes

A bid is told by phone pushes, to two people: the place's team while the bid is live, and the guest who bid when it ends. Every one comes from the server, never from the guest's Send.

## The guest: how their bid ended

A guest sends a bid and puts the phone down. Each ending is one Me › Notifications row and one push (MESITA-6767):

| Ending | Row | English push (`_shared/notifications/push-text.ts`) |
| --- | --- | --- |
| Accepted | the won bid's `credit_arrived` row, which names `bid_id` | "{Place} · Accepted your bid. MX$1,000 in credits now, MX$500 bonus in 1 hour." (`bid.accepted`; `bid.accepted.unnamed` "A place accepted your bid. …" under "Mesita") |
| Card declined at Accept | `bid_ended`, outcome `failed`, naming the place that tried | "{Place} · Your card was declined, so your bid is closed. Nothing was charged." (`bid.failed`) |
| Expired | `bid_ended`, outcome `expired` | "Mesita · No place accepted your bid. Nothing was charged." (`bid.expired`) |

The title is the place's name where there is one; an expiry has none. When the bonus lands is the row's own `bonus_wait_minutes`, written by `waitText` ("1 hour", "3 hours", "45 minutes"), never typed, so the push can never disagree with the money. A voucher's credit push reads its wait the same way: "Bonus of MX$150 in 3 hours." A row with no wait names none. The sentences exist in en, es-MX and pt-BR; each device gets the guest's language, as for every push. A cancelled bid writes nothing: the guest cancelled it.

**One row, one push, per bid.**

- Accepted is the credit's own row and push: `wallet_notify_purchase_credited` adds `bid_id` when the purchase is a bid's (`voucher = 'bid'`), and the settler that credited it pushes it ([Accepting a bid](accepting.md)). No second row is written for the win.
- `bid_ended` is written by `wallet_bid_ended_notice`, called by the trigger `wallet_bids_ended_notice` when a bid becomes `failed` or `expired`, whoever moved it: `business-bid-accept`'s close, the minute cron `wallet_bids_expire`, or an Accept that found it past its time. The index `consumer_notifications_bid_ended_key` keeps one row per bid. A failed write is a warning and never stops the bid from ending.
- `failed` means only that the bank declined the card (MESITA-6765); an Accept that never finished puts the bid back to live and writes nothing.
- Each push is claimed on its row (`consumer_push_event_claim`), three tries at most, so whoever offers it, it goes out once.

**Who sends it.** Accepted: the credit's settler, at once. Card declined: `business-bid-accept`, at once, when its own close failed the bid. Everything else, and any of these that missed: the minute cron `cron-bid-pushes`, for the `bid_ended` rows of the last 10 minutes still unsent (`wallet_bid_guest_pushes_due`). A phone that registers later is caught up from Me › Notifications (`bidEndedCatchUp`, `creditArrivedCatchUp`).

**The switch.** The console's `bid_guest` turns them all off, the won bid's credit push included ([Admin notifications](../admins/money-and-notifications.md)); it is on by default. The rows show in Me › Notifications either way.

**A tap.** The push's `data` is `{ kind: "bid_ended", bid_id }`, or the credit's `{ kind: "credit_arrived", place_name, bid_id }`: never an amount. On the phone `tappedPushPath` opens the bid's ticket, `/me/bid?id=<bid>`, and so does the row in Me › Notifications.

## The team: a bid while it is live

Each place a bid was sent to hears about it three times while the bid is live, always from the minute cron. Tapping a push opens Business › Bids on that bid.

| Stage | When | English text |
| --- | --- | --- |
| 1 | at the start | "New bid · MX$1,000 at 50% · 60 minutes" (`bid.team_new`) |
| 2 | when the bonus is halfway down its fall: at or under start − (start − floor) / 2, as integers, which is 35% and minute 30 with today's numbers | "Bid now at 35% · MX$1,350 credit" (`bid.team_sixty`) |
| 3 | in the bid's last 5 minutes (`LAST_MINUTES`), counted from `expires_at`: minute 55 of the hour, the bonus at 22.5% and still falling | "Last 5 minutes: MX$1,000 at 22.5%" (`bid.team_last`) |

Every number is the bid's own at the moment of the push: the amount, the bonus now as a whole percent rounded down, the credit, the minutes left. The title is the place's name ("Mesita" without one). The sentences exist in en, es-MX ("Nueva oferta…", "La oferta va en…", "Últimos 5 minutos…") and pt-BR; each member gets their own language.

**Who hears it.** Only the members who can accept it (MESITA-6771, widened by MESITA-6944): the place's owner and editors, and Mesita staff on any seat of the place (a seat whose `consumer_id` is a bound `super_admins.user_id`). A viewer is never pushed: the push would bring them to an Accept that answers `viewer_only`. They still see the bid on Bids, with Accept greyed ([Accepting a bid](accepting.md#who-accepts)). Each of those seats (`place_members` with no `revoked_at`) still needs its own New bid switch on (`place_members.notify`, read by `teamSwitchesFrom` in `_shared/business/team-push.ts`); `bidRecipientsFrom` in `_shared/wallet/bid-team-push.ts` is the rule. Never the guest who bid. A person on two teams named in one bid hears each stage once. The console's switch `bid_team` turns them all off; it is on by default.

**Once, and never late.**

- `wallet_bid_team_pushes` holds one row per bid, place and stage.
- `wallet_bid_team_push_claim` takes a try (at most 3; a claim is held 2 minutes) only while the bid is live, before its time, sent to that place, and the stage is the one due now (`wallet_bid_team_stage_due` in SQL, twin `bidTeamStageDue` in `_shared/wallet/bid-team-push.ts`).
- `wallet_bid_team_push_done` closes the row `sent`, or `no_device` when nobody on the team could be told (not retried).
- A tick that finds a higher stage due closes the lower ones `skipped_lower_stage`, so a stale "New bid" never follows the halfway push.
- The bid is read again just before Expo is called, so nothing is pushed once the bid is accepting, accepted, expired, cancelled or failed.

The team push's `data` is `{ kind: "bid_team", place_id, bid_id }`. These pushes have no Me › Notifications row and no catch-up. On the phone, `tappedPushPath` in `apps/mobile/src/features/notifications/push.ts` turns it into `/business/place/<placeId>/bids?open=<bidId>`, from a running app or a cold start ([Bids on the Business side](business-app.md)).

## The sender

`cron-bid-pushes`, called every minute by the pg_cron job `push-bids` through `internal.cron_http_post`. The job calls out only while the `bids` flag is on and either a bid is live or a `bid_ended` row of the last 10 minutes is still unsent; the function itself answers 200 with nothing due while the flag is off. One tick sends the team's pushes (at most 200, `DUE_PER_TICK`), then the guest's (at most 200, `GUEST_DUE_PER_TICK`). It answers 500 only for a database or claim failure; an Expo miss releases the try for the next tick. Each tick logs `{due, sent, errors, guest}`.

**Kill switches.** The console's `bid_team` and `bid_guest` switches (next push), or a forward migration with `select cron.unschedule('push-bids')`; reverting the migration file does not unschedule the job.

Code: `_shared/wallet/bid-team-push.ts`, `_shared/wallet/bid-guest-push.ts`, `_shared/wallet/credit-push.ts`, `supabase/supabase/functions/cron-bid-pushes/`; migrations `20270129204500_bid_team_pushes.sql`, `20270131170000_bid_fifteen_minutes_and_card_change.sql` (the last 5 minutes), `20270131193000_bid_one_hour.sql` (the hour, which moved stage 3 to minute 55 by itself) and `20270131210000_bid_guest_pushes.sql` (the guest's). Tests: `tests/database/bid_team_push_claim.test.sql`, `tests/database/bid_guest_push.test.sql`, `_shared/wallet/bid-team-push.test.ts`, `_shared/wallet/bid-guest-push.test.ts`, `_shared/wallet/credit-push.test.ts`.
