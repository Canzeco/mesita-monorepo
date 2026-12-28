# Rewards: the doors

> Part of [Rewards](README.md).

Nine Edge Functions, four callers. The rules are the database's ([The model](model.md)); a door only checks who is asking, calls one function and shapes the answer. The code is `supabase/supabase/functions/_shared/rewards/`: `gate.ts` (is Rewards on here), `guest-card.ts` (the guest's card and its state), `scan.ts` (the staff), `card-code.ts` (the QR's code) and `rewards.ts` (the reads and the owner's settings).

## Is Rewards on here

Rewards is on at a place when the switch on Admin › Capabilities is on, **or** when the place is on the list of test places beside it ([Capabilities](../admins/capabilities.md)). `rewardsOn` in `_shared/core/capabilities.ts` is the one reader. Below, "off" means off there.

- **Off, a door that starts something refuses:** 404 `not_available`. That is joining, and the owner's four doors.
- **Off, what a guest holds stays.** A full card is still shown with its QR, still scans as `full` and is still given. A card with some visits is shown with its count kept and no QR, and scans as `paused`. A guest can always leave.
- **A switch that cannot be read is not off.** The doors answer 503 `try_again`, so a database fault never tells staff their card stopped working.

### Test places

`rewards_test_places`, beside the switches in `capabilities_config`, is a list of at most 20 place ids where Rewards works **while its switch is off** (Pato, 2026-12-22). It only ever opens Rewards: with the switch on, the list changes nothing. An entry that is not a place id opens nothing and is logged.

It is saved with the page's section: sent, it replaces the list whole; not sent, the stored one stays, so an older tab that saves a switch keeps it. The admin's read carries it, `business-identity-get` says which of the caller's own places are on it, and no guest answer does. The admin edits it in the **Rewards test places** box of Admin › Capabilities (MESITA-7740). Its search runs in the browser over every place (`admin-places-search`), ignores case and accents and skips a place already chosen. Add and Remove save nothing until the page's Save, which sends the list only when it changed. If the places do not load, the chosen ones show their ids and can only be removed. A deleted place says so.

Rewards is tried there first: Mesita's own test place, then a few pilot places. To end a pilot: tell the place and its members, leave the place on the list for 30 days, then take it off. Full cards stay owed.

## Every answer

Every refusal is `{ ok: false, code, error }`, with two exceptions that carry no `code`: a malformed request (invalid JSON, or an id that is not one) is 400 `{ ok: false, error }`, and a fault inside is 500 `{ ok: false, error, request_id }`. After a 500 it is safe to ask again: a visit counts once a day, and a Given is written once a cycle. "Written" says whether the call changed anything.

| Door | Answer | Status | Written | What the caller does |
| --- | --- | --- | --- | --- |
| `service-reward-scan` | `counted`, `filled` | 200 | one visit | Show the count. `filled` offers Given at once. |
| | `already_today`, `full`, `paused` | 200 | no | Show the card as it stands. `full` offers Given. |
| | `card_gone` | 404 | no | Ask the guest to open their card again. |
| | `card_left`, `card_off` | 409 | no | Say so. |
| | `own_card` | 403 | no | Say so. |
| `service-reward-redeem` | `redeemed` | 200 | the reward, once | Show the new, empty card. The same browser asking again hears `redeemed` again and nothing is written. |
| | `already_given`, with `given_at` | 200 | no | Another phone gave it: do not give it again. |
| | `not_full` | 409 | no | Show the card as it stands. |
| | `card_gone` 404, `own_card` 403 | | no | As above. |
| both staff doors | `card_scan_limit`, with `retry_at` | 429 | no | Wait until then. |
| | `bad_request` | 400 | no | Scan again. |
| `consumer-reward-card-get` | a `state`, below | 200 | no | Draw that state. |
| | `no_card` | 404 | no | The place has no card, or its card is off. |
| `consumer-reward-join` | `joined`, `rejoined`, `already` | 200 | the card, on the first two | Show the card. |
| | `profile_needed`, with `missing` | 409 | no | Ask for those, save through `consumer-profile-update`, join again. |
| | `no_card` 404, `sign_in` 401 | | no | Say so; sign in. |
| `consumer-reward-pass-get`, `public-reward-pass-serve` | | | | [The card in a wallet](wallet-passes.md#the-doors) |
| `consumer-reward-leave` | `left`, `already` | 200 | `left` only | Read the card again: it is `left`, or `left_full` with its QR when a reward is still owed. |
| | `no_card` 404, `sign_in` 401 | | no | |
| `business-rewards-get`, `-members-list`, `-events-list`, `-sheet-get` | the page, the members, what happened, the printed sheet | 200 | no | |
| `business-rewards-save` | `settings` | 200 | the settings | Keep the new `updated_at`. |
| | `bad_switch`, `bad_line`, `line_too_long`, `bad_stamp` | 400 | no | Fix the field. |
| | `viewer_only` | 403 | no | |
| | `stale` | 409 | no | Read again, keep the draft, let the owner decide. |
| any that signs or checks a code | `not_ready` | 503 | no | Mesita has not set the key. Tell Mesita; trying again does not help. |
| any that asks the switch | `try_again` | 503 | no | Try again. |
| | `not_available` | 404 | no | Rewards is off here. |

One scan, and what comes back:

```
POST service-reward-scan   { "code": "r1.…", "scanner_id": "<uuid>" }
200  { "ok": true, "outcome": "counted", "place": { "id": "…", "name": "Casa" }, "guest": { "first_name": "Ana" },
       "visits": 3, "visits_to_fill": 7, "cycle": 1, "full": false, "reward_line": "A free coffee" }
404  { "ok": false, "code": "card_gone", "error": "That card doesn't scan. Ask the guest to open their card again." }
```

The owner's doors: [The owner's side](business-page.md).

## The guest: rewards.mesita.ai

`consumer-reward-card-get` works out one `state`, so the page works nothing out:

| State | Who | QR |
| --- | --- | --- |
| `preview` | not a member: the card to get | no |
| `active` | a member | yes |
| `full` | a member whose card is owed, under every switch | yes |
| `left` | left a part-filled card, and can get it back | no |
| `left_full` | left a full card: still owed, under every switch | yes |
| `place_off` | a member, while the place's card is off or the place is closed; the count is kept | no |
| `paused` | a member, while Rewards is off here; the count is kept | no |

`can_rejoin` is true for `left`, and for `left_full` while Rewards is on. A state with no QR answers `code` and `url` as null. `picture` is the [drawn card](pictures.md)'s address, or null until it is ready. [`wallets`](wallet-passes.md#what-the-guest-sees) too.

**`stamps_only: true`** (optional, MESITA-7772) answers the count alone, for Mini's visits card reading it again and for Mesita builds from before MESITA-8099, which show stamps under the credits: no code, no picture and no key asked, so never `not_ready`.

Joining needs a first name and a year of birth on the profile, and nothing else: never sex, and Instagram only as an offer on [the guest's page](guest-page.md#getting-the-card), saved by `consumer-instagram-claim`. `consumer-profile-update` holds the age floor of 14.

## The staff: Mesita Service

Both staff doors check in one order: the body, the key, the code's signature, the per-card limit, the card and its epoch, whether Rewards is on there, then the one database call. A forged code costs no database call and spends no card's tries. **Given asks no switch**, because what was filled is owed.

The limits are 30 scans and 30 Givens an hour for one card ([Limits](../admins/limits.md)). A limit that cannot be read lets the call through, as on every open door: the real bound is one visit a day, held by the database. No limit per address: phones on one carrier share one.

**Given sends the `cycle` the scan answered**, always: `{ code, cycle, scanner_id }`. It names which card the staff saw, so a second tap after a lost answer hears `redeemed`, another phone hears `already_given`, and an old page can never give the next card. Without it both hear 409 `not_full`.

`scanner_id` is a random number the scanning browser keeps and sends with both calls. It lets the same phone ask again after a lost answer, and it is the only trace of a guest who scans their own card. A missing one never blocks a scan.

## The card's code

The QR on a card is `https://service.mesita.ai/card/<code>`. The code is `r1.<membership>.<epoch>.<signature>`: which card, its code epoch, and a signature only the server can make (`_shared/rewards/card-code.ts`). Nothing is stored, so the card page, the picture and a wallet pass all carry the same code, and it never expires by itself.

**The key is the Edge Function secret `REWARD_CARD_SECRET`**, and nothing stands in for it: until it is set, the doors that sign or check a code answer 503 `not_ready` and log the name of the missing secret. Joining checks it before it writes. To set it: Supabase dashboard, Edge Functions › Secrets, `REWARD_CARD_SECRET`, 32 random bytes or more. Set it once: **changing it ends every guest's code at the same moment**, and each guest must open their card again. Change it only if it leaked.

The Pay QR is `…/pay/<token>` on the same site, so one scanner reads both and the two can become one code later.

The place's printed QR is another address: `https://rewards.mesita.ai/<place id>`, the place's card page. It uses the place's id, which never changes, so a printed QR outlives a rename.

## Who can scan, and what a photo of a code can do

Anyone who holds the card's QR can scan it, the same as the Pay QR: no waiter codes, no paired phones. **Whoever holds a photo of a code can count that card's visit once a day, and press Given on a full card.** So a guest who opens their own QR on another phone every day can fill a whole card, and earn its reward, without coming. The staff look at the card before they give, and `scanner_id` shows a card that one phone alone fills. Closing it would need a paired staff phone, which Mesita does not ask for payments either.

The one caller refused is the card's own guest when their session rides the call (403 `own_card`). Mesita Service carries no guest session, so it never fires from there.

## What an operator can do

No door does these. Mesita does them in SQL.

- **Turn one place's card off:** `enabled` to false on its `place_rewards` row, and `updated_at` to `clock_timestamp()` in the same update, so an owner's page that is already open hears `stale` instead of switching it back on. Its cards keep their counts, and full ones are still given.
- **End one card's code:** add one to `code_epoch` on the `reward_memberships` row. Every code made before stops scanning; the guest opens their card and has a new one.
- **Put back a card given by mistake.** Its `reward_events` say what it was: the last `redeemed` row carries the cycle and the count. If nothing has counted since, delete that row and set the membership back to that cycle, with `visits` and `visits_to_fill` at that count and `full_at` to now, in one transaction. If a visit counted since, leave it, and let the place give the reward by hand.
