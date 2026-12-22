# The switches

Two sets of on/off switches decide which events buzz a phone. The server holds one switch per event type for everyone; each member of a place's team holds their own switches, stored on their seat at each place. Neither set ever hides a row from Me › Notifications: a switch decides only the push.

## The server's switches

One switch per event type (`PUSH_EVENTS` in `_shared/notifications/policy.ts`). No page edits them: the admin Notifications page was removed (Pato, 2026-12-18, MESITA-7367), because a guest will set their own notifications in the guest app's settings.

| Event type | What it covers |
| --- | --- |
| `voucher_principal_credited` | A voucher purchase credited |
| `bonus_credited` | A voucher's bonus landed |
| `bill_payment_completed` | A bill paid |
| `reservation_made` | A reservation request reached the place |
| `reservation_finished` | Confirmed, declined, expired, or cancelled by the place |
| `reservation_needs_answer` | A counter-offer or a proposed change the guest must answer |
| `bid_team` | A place's team hears about a bid (new, halfway down, last 5 minutes) |
| `bid_guest` | The guest hears how their bid ended (accepted, card declined, expired) |
| `bids_open` | The guests who asked hear that Bid Credits are here, once. Its sender is gone (MESITA-7602, [The promo's list](../bids/launching-bids.md#the-promos-list)) |
| `commerce_ended` | A place's Commerce account ended: its guests' credit is locked, and its team and its guarantor are told |
| `guest_payouts` | A guest's Refund moved (the restaurant paid, it was paid, it came back), or the bank account Mesita pays changed |

Every type is on by default. The stored value is `app_config.notifications_config`, `{ "<event type>": true | false }`; a key that is missing or not a boolean reads its default, and a failed read reads every default, so the important pushes keep going. A sender asks `pushAllowed` before each push, with no cache, so a stored switch decides the very next push. The column is empty today, so every event is on.

## A team member's own switches

Notifications belong to the person, like the language (Pato, 2026-12-22, MESITA-7660), so the switches are on the Account page of the Mesita Business phone app (`features/business/account/notifications-card.tsx`; they were under a place's Team card until then), one set for every place the person is on. The stored shape did not change: it is still one set a seat. The card reads every seat, shows a switch on only when it is on at all of them, and a flip writes the same value to each seat, one call a place; a seat joined later starts at the defaults until the next flip. The website has no switches (MESITA-7231), because only that app receives these pushes; its Account page has one row that says so. The switches live on the member's seat (`place_members.notify`); `business-place-get` reads them and `business-notifications-set` writes them (body `{ place_id, switches }`). The caller's own seat decides, owner, editor or Mesita staff with a live seat; no live seat answers 409 `no_seat`. Unknown events and non-boolean values are dropped, and a body with nothing valid is a 400.

The events (`TEAM_PUSH_EVENTS` in `_shared/business/team-push.ts`) are `new_bid`, `voucher_sold`, `table_request` and `payout`, all on by default. Today only `new_bid` has a sender: the bid pushes check it for each member, together with the server's switch `bid_team`. The other three are stored and shown but no push reads them yet. How the team is formed is [Managers](../managers/README.md).
