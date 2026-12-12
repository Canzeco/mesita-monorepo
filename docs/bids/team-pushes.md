# The team's bid pushes

A place learns about a bid from a phone push. Each place a bid was sent to hears about it three times while the bid is live, always from the minute cron, never from the guest's Send. Tapping a push opens Business › Bids on that bid.

## The three pushes

| Stage | When | English text (`_shared/notifications/push-text.ts`) |
| --- | --- | --- |
| 1 | at the start | "New bid · MX$1,000 at 50% · 60 minutes" (`bid.team_new`) |
| 2 | when the bonus is halfway down its fall: at or under start − (start − floor) / 2, as integers, which is 35% and minute 7.5 with today's numbers | "Bid now at 35% · MX$1,350 credit" (`bid.team_sixty`) |
| 3 | in the bid's last 5 minutes (`LAST_MINUTES`), counted from `expires_at`: minute 55 of the hour, after 45 minutes at the floor | "Last 5 minutes: MX$1,000 at 20%" (`bid.team_last`) |

Every number is the bid's own at the moment of the push: the amount, the bonus now as a whole percent rounded down, the credit, the minutes left. The title is the place's name ("Mesita" without one). The sentences exist in en, es-MX ("Nueva oferta…", "La oferta va en…", "Últimos 5 minutos…") and pt-BR; each member gets their own language, as for every push.

## Who hears it

Only the members who can accept it (MESITA-6771): the place's owner, and Mesita staff on a seat of the place (a seat whose `consumer_id` is a bound `super_admins.user_id`). An editor is never pushed: the push would bring them to an Accept that answers `owner_only`. They still see the bid on Monitor › Bids, with Accept greyed ([Accepting a bid](accepting.md#who-accepts)). Each of those seats (`place_members` with no `revoked_at`) still needs its own New bid switch on (`place_members.notify`, read by `teamSwitchesFrom` in `_shared/business/team-push.ts`); `bidRecipientsFrom` in `_shared/wallet/bid-team-push.ts` is the rule. Never the guest who bid. A person on two teams named in one bid hears each stage once. The console's switch `bid_team` turns them all off ([Admin notifications](../admins/money-and-notifications.md)); it is on by default.

## Once, and never late

- `wallet_bid_team_pushes` holds one row per bid, place and stage.
- `wallet_bid_team_push_claim` takes a try (at most 3; a claim is held 2 minutes) only while the bid is live, before its time, sent to that place, and the stage is the one due now (`wallet_bid_team_stage_due` in SQL, twin `bidTeamStageDue` in `_shared/wallet/bid-team-push.ts`).
- `wallet_bid_team_push_done` closes the row `sent`, or `no_device` when nobody on the team could be told (not retried).
- A tick that finds a higher stage due closes the lower ones `skipped_lower_stage`, so a stale "New bid" never follows the halfway push.
- The bid is read again just before Expo is called, so nothing is pushed once the bid is accepting, accepted, expired, cancelled or failed.

## The sender

`cron-bid-pushes`, called every minute by the pg_cron job `push-bids` through `internal.cron_http_post`. The job calls out only while the `bids` flag is on and a bid is live; the function itself answers 200 with due 0 while the flag is off. It sends at most 200 pushes a tick (`DUE_PER_TICK`). It answers 500 only for a database or claim failure; an Expo miss releases the try for the next tick. Each tick logs `{due, sent, errors}`.

The push's `data` is `{ kind: "bid_team", place_id, bid_id }`: never an amount, a token or a link. On the phone, `tappedPushPath` in `apps/mobile/src/features/notifications/push.ts` turns it into `/business/place/<placeId>/bids?open=<bidId>`, from a running app or a cold start ([Bids on the Business side](business-app.md)).

**Kill switches.** The console's `bid_team` switch (next tick), or a forward migration with `select cron.unschedule('push-bids')`; reverting the migration file does not unschedule the job.

Code: `_shared/wallet/bid-team-push.ts`, `supabase/supabase/functions/cron-bid-pushes/`, migrations `20270129204500_bid_team_pushes.sql` and `20270131170000_bid_fifteen_minutes_and_card_change.sql` (the last 5 minutes); `20270131193000_bid_one_hour.sql` made the hour, which moved stage 3 to minute 55 by itself. Tests: `tests/database/bid_team_push_claim.test.sql`, `_shared/wallet/bid-team-push.test.ts` (an editor is left out, staff on a seat is not).
