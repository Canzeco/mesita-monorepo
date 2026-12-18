# The switches

Two sets of on/off switches decide which events buzz a phone. Mesita's admins hold one switch per event type for everyone; each member of a place's team holds their own switches for that place. Neither set ever hides a row from Me › Notifications: a switch decides only the push.

## The admin switches

Admin › Settings › Notifications (`apps/web-admin/src/app/(app)/notifications/`) shows one switch per event type. The list, its order, each label and each default are the server's (`PUSH_EVENTS` in `_shared/notifications/policy.ts`); the console keeps only a line saying when each fires.

Admin › Settings › Notifications lists only the events of features that are open; `premier_renewal_reminder`, `premier_billing`, `bid_team`, `bid_guest`, `commerce_ended` and `guest_payouts` are kept here and left off the page while their features are off (MESITA-7318).

| Event type | What it covers |
| --- | --- |
| `voucher_principal_credited` | A voucher purchase credited |
| `bonus_credited` | A voucher's bonus landed |
| `bill_payment_completed` | A bill paid |
| `reservation_made` | A reservation request reached the place |
| `reservation_finished` | Confirmed, declined, expired, or cancelled by the place |
| `reservation_needs_answer` | A counter-offer or a proposed change the guest must answer |
| `premier_renewal_reminder` | A Premier year renews in seven days |
| `premier_billing` | A Premier renewal failed or ended, and the owner's take-over offer |
| `bid_team` | A place's team hears about a bid (new, halfway down, last 5 minutes) |
| `bid_guest` | The guest hears how their bid ended (accepted, card declined, expired) |
| `commerce_ended` | A place's Commerce account ended: its guests' credit is locked, and its team and its guarantor are told |
| `guest_payouts` | A guest's Refund moved (the restaurant paid, it was paid, it came back), or the bank account Mesita pays changed |

Every type is on by default. The stored value is `app_config.notifications_config`, `{ "<event type>": true | false }`; a key that is missing or not a boolean reads its default, and a failed read reads every default, so the important pushes keep going. A sender asks `pushAllowed` before each push, with no cache, so a saved switch decides the very next push.

The page reads and writes through the `notifications` section of `admin-config-get` and `admin-config-update`. A save flips one switch and keeps the others as stored. It must carry the `updatedAt` the page last saw: a stale or missing stamp is refused with 409 and nothing is written, and the page asks to reload ([Admins](../admins/README.md)).

## A team member's own switches

In the deprecated Mesita Business phone app, General › Notifications lets each member of a place's team turn off events for that place on their own phone. The website has no such card (MESITA-7231), because only that app receives these pushes. The switches live on the member's seat (`place_members.notify`); `business-place-get` reads them and `business-notifications-set` writes them (body `{ place_id, switches }`). The caller's own seat decides, owner, editor or Mesita staff with a live seat; no live seat answers 409 `no_seat`. Unknown events and non-boolean values are dropped, and a body with nothing valid is a 400.

The events (`TEAM_PUSH_EVENTS` in `_shared/business/team-push.ts`) are `new_bid`, `voucher_sold`, `table_request` and `payout`, all on by default. Today only `new_bid` has a sender: the bid pushes check it for each member, together with the admin switch `bid_team`. The other three are stored and shown but no push reads them yet. How the team is formed is [Managers](../managers/README.md).
