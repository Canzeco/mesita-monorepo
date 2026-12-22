# The place doors: what each answers

The calls behind a place's team and [Joining, transferring, removing](joining-and-handing-over.md): every refusal, the numbers behind them, and the weekly check that the data is right.

Every answer is `{ ok: true, … }` or `{ ok: false, code, error }`, where `error` is the sentence a person can read. A malformed id is a 400 with no code, except where the table says so. A 500 carries a `request_id` that finds its line in the function's log, never the database's words.

One word each: an owner **transfers** a place (to another person, who accepts) or **removes** it (it leaves Mesita Business with nobody); a place whose Commerce account is still open or owes is **Closing** until that account is settled. Mesita staff **hand over** a place to a member of its team at once.

## Transfer

**`business-place-transfer`** with `{ place_id, action, email?, owed_cents?, currency? }`, where `action` is `offer`, `cancel`, `accept` or `decline`. The SQL is `place_transfer`; the body `_shared/business/place-transfer.ts`.

| Code | Status | When | What the page does next |
|---|---|---|---|
| `bad_place_id`, `bad_action` | 400 | the call is malformed | nothing: a bug in the caller |
| `bad_email` | 400 | no email, or not one | keeps the dialog open on the field |
| `yourself` | 400 | the email is the owner's own | the same |
| `not_found` | 404 | not the caller's place | shows the sentence |
| `closing` | 409 | the place is Closing | shows the sentence: Keep it first |
| `credit` (`owed_cents`, `currency`) | 409 | guests hold credit, or a payment is open | leads to Remove |
| `too_many` | 429 | 10 offers in 24 hours | shows the sentence |
| `no_offer` | 409 | cancelled, or made to another email | says to check the Google account |
| `expired` | 409 | the offer is over 30 days old | the owner sends it again |
| `too_soon` (`opens_at`) | 409 | accepted within 24 hours of the offer | says when it opens |
| `changed` (`owed_cents`, `currency`) | 409 | the credit is not what the dialog showed | shows the new amount and asks again |
| `in_flight` | 409 | a payment is open at this moment | shows the sentence: try in a few minutes |
| none | 500 | the write could not be confirmed | reloads before saying anything |

```
{ "place_id": "…", "action": "offer", "email": "ana@example.com" }        → { "ok": true, "email_sent": true }
{ "place_id": "…", "action": "cancel" }                                   → { "ok": true }
{ "place_id": "…", "action": "accept", "owed_cents": 0, "currency": null } → { "ok": true, "already": false, "owed_cents": 0, "currency": "mxn" }
{ "place_id": "…", "action": "decline" }                                  → { "ok": true }
```

## Remove

**`business-place-remove`** with `{ place_id, action }`, where `action` is `close` or `cancel`, the owner or Mesita staff. The SQL is `place_close`; the body `_shared/business/place-remove.ts`. It answers `outcome`: `removed`, `closing` (with `owed_cents`, `currency` and `commerce`, the Commerce account's status that holds it: Commerce ends first, MESITA-7658) or `open` (a `cancel` put it back).

| Code | Status | When | What the page does next |
|---|---|---|---|
| `bad_action` | 400 | the call is malformed | nothing: a bug in the caller |
| `owner_only` | 403 | an editor or a viewer | shows the sentence |
| `not_found` | 404 | no such place, no access, or it has no owner | shows the sentence |
| none | 500 | the write could not be confirmed, or a read failed | shows the sentence, which says which of the two it was |

## A request to join

**`business-join-request-decide`** with `{ request_id, action, role }`, where `action` is `accept` (with `role` `editor` or `viewer`) or `decline`. The owner of the request's place, or Mesita staff. The SQL is `place_join_decide`; the body `_shared/business/join-requests.ts`. Accept seats the person at that one place and emails them.

| Code | Status | When |
|---|---|---|
| `bad_action`, `bad_role` | 400 | the call is malformed |
| `owner_only` | 403 | an editor or a viewer of the place |
| `not_found` | 404 | no such request, already answered, over 30 days old, or no access |

## The team

All take `place_id`, and all but the read and the leave are the owner's or Mesita staff's (403 `owner_only`). A stranger gets 404 `not_found` first ([Seats and roles](seats-and-roles.md#the-gate)).

- **`business-team-get`** `{ place_id }`: the team ([The Team card](the-team-card.md#what-it-reads)).
- **`business-editor-invite`** `{ place_id, email, role, resend? }`: `bad_email`, `bad_role`, `self` 400; `already_invited` 409 ([Invites](invites.md)).
- **`business-member-role-set`** `{ place_id, manager_id, role }`: `bad_role` 400; `not_found` 404; `cannot_change_owner`, `member_changed` 409.
- **`business-member-remove`** `{ place_id, manager_id }` or `{ place_id, invite_id }`: `not_found` 404; `cannot_remove_owner`, `member_changed` 409.
- **`business-place-signal-answer`** `{ place_id }`, the owner or an editor: answers a "guests reported your place" notice with "we're open" ([Signals](../closure/signals.md#telling-the-owner)); `viewer_only` 403, `not_found` 404.
- **`business-place-leave`** `{ place_id }`, the caller's own seat: `not_found` 404; `take_out` 409 for the owner, who removes or transfers the place instead.
- **`business-owner-transfer`** (staff) is in [Handing the place over](changing-the-team.md#handing-the-place-over).

## The reads

- **`business-my-places-get`** `{}`, the Places page: `places`, the places the caller owns, each with `closing` (`since`, `owed_cents`, `currency`, and `commerce`, the status of the account that must end first, or null), `reported` (`signal`, `since`: guests reported it and nobody answered yet), `move` (the offer out: `email`, `offered_at`, `opens_at`, `ends_at`) and `credit` (what guests hold, and `blocked` when it cannot be offered); `requests`, who asks to join them; `offers`, places other people offered the caller. A place's team is `business-team-get`. The body is `_shared/business/my-places.ts`.
- **`business-identity-get`** adds `offered`, true while someone offers the caller a place, and each place's `join` (`status`, `asked_at`) when the caller asked its owner to join.

## The numbers

| What | How much |
|---|---|
| An offer can be accepted after | 24 hours |
| An offer ends after | 30 days |
| Offers an owner makes | 10 in 24 hours |
| A join request ends after | 30 days |
| Asking again after a decline | 30 days |
| New join requests a place takes | 10 in 30 days |
| An invite ends after | 14 days |

## The weekly check

The doctor runs this read-only query every week. Both counts must be `0`; any other number is a P1 that names its repair.

```sql
with seats as (
  select place_id, consumer_id, role from public.place_members
   where revoked_at is null and expires_at > now()
)
select
  (select count(*) from public.place_handovers h
    where not exists (select 1 from seats s where s.place_id = h.place_id and s.role = 'owner' and s.consumer_id = h.owner_id)) as handovers_of_another_owner,
  (select count(distinct s.place_id) from seats s
    where s.role <> 'owner'
      and not exists (select 1 from seats o where o.place_id = s.place_id and o.role = 'owner')) as teams_without_owner;
```

- `handovers_of_another_owner`: an offer or a Closing outlived its owner. The trigger `place_members_handover` drops the row when the owner changes; find the write that skipped it, then delete the row.
- `teams_without_owner`: editors or viewers on a place nobody owns. Staff make one of them the owner (Make owner), or revoke them; then find the write that left them.
