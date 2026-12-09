# The instant check

A checkout checks a typed code before any payment. Two Edge Functions answer with the same reply, one per caller: `consumer-partner-code-check` for the guest app and `business-partner-code-check` for the Business Console, each behind its own sign-in. The body is `{ code, place_id?, list_cents? }`: the place being paid for when there is one, and up to eight list amounts the screen shows. A body `{ probe: true }` answers only whether codes are on (one flag read, no limit slot, no lookup), so a paid card decides whether to show the field.

| Answer | HTTP | When | Payer sees |
| --- | --- | --- | --- |
| `ok` | 200 | the code is live | the stored code, 10 (percent off) and, for each list amount sent, the charge the start will make (`prices`) |
| `not_found` | 200 | unknown, malformed, deactivated, or its partner left | "This code doesn't exist" |
| `expired` | 200 | past `expires_at`, and not a code in its 25-hour grace that renews | "This code has expired" |
| `own_code` | 200 | the payer is the code's partner, or the code's partner is a live owner of the place being paid for | "You can't use your own code" |
| `limit` | 429 | the account used up its checks | "Too many codes tried. Try again later", with `retry_at` |
| `not_available` | 404 | `genesis_partners` is off | no field is shown |
| failure | 500 | the limit or the read could not be asked | nothing is guessed: a failed read never answers `not_found` |

Every refusal carries its word, an English error and the sentence in English and Spanish; the screen prints it in the payer's language. No answer carries the partner's name, phone or account. The price on the screen is the server's: `prices` is computed with the same rounding the starts charge. A check writes nothing to any purchase. The Business Console's check may also keep the code: `save: true` saves a valid code for the place (owner only), and `{ place_id, remove: true }` removes it ([The saved code](saved-code.md), MESITA-6554).

**Own code.** `own_code` matches the payer's account against the partner's consumer row, and the place against the partner's live `place_members` row with role `owner`. A partner who manages a place without owning it can use their code there. In the Business Console the payer is the Google account, which can differ from the partner's phone account, so the console always sends `place_id` and the owner match catches it.

**The limit.** Each check takes one slot of the named limit `partner_code_checks_per_session` (Limits, `app_limits`; edited in Admin without a code change) for the account, before any lookup. A code create takes no slot: nothing typed reaches a lookup, and one live code per partner bounds the writes. A check over the limit answers 429, is recorded in `app_limit_hits` and logs one line naming the account. A malformed string is answered `not_found` without a lookup and without a slot, so codes cannot be probed in bulk.
