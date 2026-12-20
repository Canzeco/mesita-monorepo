# The instant check

Before any payment, a checkout asks the server whether a typed code works and what it would charge. The check writes nothing to any purchase; the payment start checks the code again on its own ([The discount at payment](discount-at-payment.md)).

## The four doors

Four Edge Functions give the same answer, one per caller: two behind a sign-in and two with none. Each runs `answerPartnerCodeCheck` in `_shared/partners/code.ts`.

- `consumer-partner-code-check`: the phone app's Add a place card, its Business side's Add and claim, and the Upgrade page.
- `consumer-place-create-anonymous-get` with `partner_code` and `list_cents`: mesita.ai's Add page (`/add`), with no sign-in. The daily limit counts the sender's hashed address instead of an account.
- `consumer-premier-anonymous-get` with `place_id`, `partner_code` and `list_cents`: a place's Upgrade page on mesita.ai, with no sign-in, counted by hashed address the same way.
- `business-partner-code-check`: the Business Console's Add and claim. It can also save or remove the place's code ([The saved code](saved-code.md)); the Console's Premier page no longer has a code field (MESITA-7478).

The body is `{ code, place_id?, list_cents? }`: the place being paid for when one exists, and up to eight list amounts the screen shows. A body `{ probe: true }` answers only whether codes are on: one flag read, no limit slot, no lookup. A paid card uses it to decide whether to show the field at all.

## The answers

| Answer | HTTP | When | Payer sees |
| --- | --- | --- | --- |
| `ok` | 200 | the code is live | the stored code, `discount_percent` 20 and, for each list amount sent, the charge the start will make (`prices`) |
| `not_found` | 200 | unknown, malformed, deactivated, or its referrer left | "This code doesn't exist" |
| `expired` | 200 | past `expires_at`, and not a code in its 25-hour grace that renews | "This code has expired" |
| `limit` | 429 | the account used up its checks | "Too many codes tried. Try again later", with `retry_at` |
| `invalid` | 400 | the body is malformed (`code` not a string, a bad `place_id`, a bad `list_cents`) | nothing; a screen bug |
| `not_available` | 404 | `genesis_partners` is off | no field is shown |
| failure | 500 | the limit or the read could not be asked | nothing is guessed: a failed read never answers `not_found` |

Every refusal carries its word, an English error and the sentence in English and Spanish (`PARTNER_CODE_SENTENCES`); the screen prints it in the payer's language. No answer carries the referrer's name, phone or account.

**The price on the screen is the server's.** `prices` comes from `partnerPrice`, the same rounding the starts charge, so the screen never computes a discount itself.

## Own code

A referrer may use their own code, for any place, theirs included: the check never answers `own_code` (the word stays known to older clients). It takes the discount but earns its referrer nothing ([The deal](deal.md)). Whether the code still counts for the place is the start's question, not the check's ([The deal](deal.md): first Premier purchase only).

## The limit

Each check takes one slot of the named limit `partner_code_checks_per_session` for the account, before any lookup. The limit's size lives in `app_limits` and is edited in the admin console without a code change ([Limits](../admins/limits.md)). A check over the limit answers 429, is recorded in `app_limit_hits` and logs one line naming the account. A malformed string is answered `not_found` with no lookup and no slot, so codes cannot be probed in bulk. Making a code takes no slot: nothing typed reaches a lookup, and one live code per referrer bounds the writes.
