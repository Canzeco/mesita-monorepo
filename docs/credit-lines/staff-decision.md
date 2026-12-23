# Approvals

Admin › Revisions › **Approvals** is where Mesita receives the [balance limits](README.md) places ask for and approves or rejects each one. It is apart from Verifications, which is about who runs a place.

## The page

The route is `/credit-lines`, read by `admin-credit-lines-list`. Three tabs: **Requests**, **All places** and **Closures**. Requests is one table, waiting ones first, with State as a column: Waiting, Waiting for Stripe (approved, not live yet), Live, Rejected, Withdrawn, or Ended (its Commerce account is no longer open). The rail row carries the count waiting and the oldest one's age ("3 · oldest 2d"); when that read fails it shows "?", never nothing.

Each row shows the place, the limit asked for ("US$1,000 → US$10,000" for a higher one), what it adds in the place's currency, the current limit and how much of it is used, Stripe Ready or Not ready, and when it was requested. Its one button is **Review** while it waits, which opens the facts with Approve and Reject, and **Details** after. They also say who decided and when. The facts are the risk (the account's age, 30 days of voucher sales, 90 days of refunds and disputes, the fee and terms shown, who asked), the [guarantor](the-guarantor.md) once a text has asked for one, and the limits the place got before with what each holds now (`place_credit_line_chain`). When the place owes balance that no live row holds, one more row says so (`unlined_cents`), so Used adds up to the outstanding.

All places and Closures are in [Approvals and People](../admins/credit-lines-and-people.md).

## Two capacities, reviewed apart

A request is for a balance limit (`standard`) or for Future Sales capacity (`special`); [Two capacities](README.md#two-capacities). `admin-credit-lines-list` reads one kind at a time, standard unless its body says `kind: "special"`: the lines, the count that waits and each line's current limit are that kind's, and each line carries its `kind`. The page lists the standard ones; no screen lists the special ones yet.

A decision names the kind it decides (`admin_decide_credit_line(…, kind)`), standard when the body names none. A line of the other kind is refused with `kind_mismatch` and nothing is written. Approving or rejecting one kind never changes a line, a limit or a waiting request of the other. A grant takes a `kind` the same way and raises that kind's limit alone; a special grant records the terms `special-2026-12`, a standard one `legacy-2026-12`. The flag `special_vouchers` does not gate these doors: a staff grant is how a pilot starts.

## The actions

`admin-credit-line-decide` (super admins, under the row lock of `admin_decide_credit_line`) answers `live`: whether the limit went live right away.

- **Approve.** It may come before Stripe is ready; the limit then goes live the moment Stripe takes payments ([Going live](request-a-credit-line.md#going-live)). Refused when the place's currency changed since the request, or a guarantor the terms ask for has not signed.
- **Reject** needs a note, and the place reads it. A limit the place already has stays.

**Nothing lowers or ends a limit by hand** (Pato, 2026-12-18). To slow a place down, switch its vouchers or Pay Bill off under All places; only ending the Commerce account ends its limit ([Terminate](terminate-a-commerce-account.md)).

**Grant capacity** (`admin-credit-line-grant`), under All places, adds any amount in the place's own currency, live at once, with a note and no US-dollar size. It is for what the catalog does not cover. It never moves the place's fee.

Codes: `not_found`, `not_pending` (already decided), `kind_mismatch` (the line is of the other kind), `currency_mismatch`, `needs_guarantor`, `commerce_account_terminated`, `note_required`, and `bad_amount` on a grant.

## How staff decide

By hand, a few minutes each, from what the page shows. The limit itself is the protection.

- **US$1,000.** Approve when the terms are accepted, the person runs the place and Google reports it operating.
- **US$10,000.** The same, for a place we know is solid, or one whose guests already bought and spent under US$1,000 with no chargeback and no complaint of balance refused at the table. One question to the owner by WhatsApp: what the limit is for. Needing cash now is a warning sign, because a short-of-cash place selling big vouchers is the likeliest to close owing its guests.
- **US$100,000.** Months of guests buying and spending under US$10,000 with nothing refused, and a call with the owner.
- **Reject or wait** when the owner does not answer or the record has chargebacks. A limit cannot be lowered later, so when in doubt approve the smaller one.

Not used: financial statements, credit-bureau checks, deposits.

## What the owner is told

A decided request is unread until someone who runs the place opens Payments: the menu shows a dot and the page says "Mesita approved a balance limit of US$10,000." or "Mesita didn't approve…" with the reason. The stamp is `decision_seen_at`, set by `business-credit-line-seen`. Granted, withdrawn and ended rows raise no notice.

One email goes to the address on the request (`_shared/admin/credit-line-notify.ts`), in Spanish for a place in pesos, else English: the limit is live, or it is approved and waits for Stripe, or it was not approved, with the reason and whether the current limit stays. A failed send is logged and never changes the decision. A Future Sales capacity decision sends the same email with its own name, and its notice is read apart: opening the balance limit's decision leaves a Future Sales capacity one unread.
