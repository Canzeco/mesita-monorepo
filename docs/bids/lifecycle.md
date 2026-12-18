# The bid lifecycle

One bid from Send to its end: the states, who moves them, the clock, the money, what goes wrong and who is told. The rules behind each part are in the other topics of this folder.

## The bid in ten lines

1. A guest picks MX$200, MX$500 or MX$1,000 (US$20, 50, 100, 200 or 500 at places in dollars; one currency per bid) and 2 to 20 places, and presses Send bid. The card's bank checks it for MX$0. Nothing is charged.
2. The bid is **Live** for 1 hour. Its bonus starts at 50% and falls 1 point every 2 minutes, reaching 20% as the hour ends.
3. The owner and editors of each picked place are pushed three times: at the start, at 35% (minute 30) and with 5 minutes left.
4. The first place whose Accept (by its owner or an editor) goes through wins. The bonus is fixed at that second, in whole pesos (or whole dollars), rounded down.
5. Only then is the guest's card charged, on the winning place's own Stripe account.
6. The guest has the price as credit at once and the bonus 1 hour later: **Paid, bonus pending**, then **Completed**.
7. Once fee collection is on (it is off today), the place receives 90% of the price at the charge and Mesita 10%, and Mesita pays the card fee ([Mesita's 10% fee on bids](mesitas-fee.md)).
8. Every other place reads **Taken by another place**.
9. The bank refuses the card at Accept: **Failed**. Nobody accepts in the hour: **Expired**. The guest takes it back: **Cancelled**. Nothing is charged in any of the three.
10. A guest has one live bid at a time.

## States

`wallet_bids.status` stores six steps: `live` · `accepting` · `accepted` · `expired` · `cancelled` · `failed`. Refunded and Disputed are read from the won bid's purchase, never stored ([The bid ticket](ticket.md)).

```mermaid
stateDiagram-v2
    [*] --> live: Send bid (card checked for MX$0)
    live --> live: the guest changes the card
    live --> accepting: an owner or editor presses Accept (bonus fixed, purchase opened)
    live --> expired: 1 hour passes
    live --> cancelled: the guest cancels, or closes the account
    accepting --> accepted: the charge succeeded (credit written)
    accepting --> failed: the bank refused the card
    accepting --> live: the place's Stripe refused, or the Accept did not finish in 2 minutes
    accepting --> expired: the same, past the hour
    accepted --> [*]
    expired --> [*]
    cancelled --> [*]
    failed --> [*]
```

What each side reads (`bidTicketStatus` in the ticket catalog):

| Stored | Guest | Winning place | Other places |
| --- | --- | --- | --- |
| live | Live (amber) | Live | Live |
| accepting | Live, plus "A place is accepting your bid…" | Live; its Accept window waits | Taken by another place |
| accepted, bonus not landed | Paid, bonus pending (blue) | Paid, bonus pending | Taken by another place (grey) |
| accepted, bonus landed | Completed (green) | Completed | Taken by another place |
| accepted, purchase refunded | Refunded (grey) | Refunded | Taken by another place |
| accepted, purchase disputed | Disputed (red) | Disputed | Taken by another place |
| expired | Expired (grey) | Expired | Expired |
| cancelled | Cancelled (grey) | Cancelled | Cancelled |
| failed | Failed (red) | Failed | Failed |

A `live` bid past its time reads Expired on every screen before the minute cron writes it.

## Transitions

| From → to | Who | Door | Guard | Money |
| --- | --- | --- | --- | --- |
| → live | Guest | `consumer-bid-send` → `wallet_bid_open` | flag `bids`; `buying_paused` off; an amount of the bid's currency; 2 to 20 places, each active, in pesos or dollars, all in that one currency, Bids on, not closed, vouchers not off, card payments on, Stripe charging; the guest's own saved card passes the MX$0 check; no other live bid | None |
| live → live (card) | Guest | `consumer-bid-card` → `wallet_bid_set_card` | bid live; the new card passes the MX$0 check | None |
| live → cancelled | Guest | `consumer-bid-cancel` → `wallet_bid_cancel` | bid live. Never behind the flag | None |
| live → cancelled | Minute cron | `wallet_bids_expire()` | the guest closed their account | None |
| live → expired | Minute cron | `wallet_bids_expire()`; also Send and Accept when they find it late | `expires_at` passed | None |
| live → accepting | Owner or editor (or Mesita staff) | `business-bid-accept` → `wallet_bid_accept_open` | flag; `buying_paused` off; place Stripe charging; bid live, before its time, sent here; place not closed, vouchers on, card payments on; credit room holds price + bonus | Bonus and 10% fee fixed; purchase row opened (`voucher = 'bid'`); nothing charged |
| accepting → accepted | Server | `chargeBidPurchase` → `wallet_bid_accept_close`; or the webhook / settle cron credits, then `wallet_bids_expire()` | the PaymentIntent succeeded | Card charged; price spendable now, bonus in 1 hour |
| accepting → failed | Server | `wallet_bid_accept_close`; or `wallet_bids_expire()` | Stripe answered `card_error` (declined, or a bank check nobody is there to pass), or the saved card is gone | PaymentIntent cancelled; nothing charged |
| accepting → live / expired | Server | `wallet_bid_accept_release`; or `wallet_bids_expire()` | the purchase was released `bid_place:*` (the place's Stripe refused, Mesita aborted, or the settle cron's 2-minute limit), or was given up unpaid | PaymentIntent cancelled first; nothing charged |

The steps of an Accept and the 2-minute limit: [Accepting a bid and the charge](accepting.md).

## A MX$1,000 bid, minute by minute

| Clock | What happens |
| --- | --- |
| 0:00 | Send. The bank checks the card for MX$0. Live at 50% (MX$1,500 credit). Each owner and editor: "New bid · MX$1,000 at 50% · 60 minutes" |
| 18:00 | An owner presses Accept at 41%: bonus MX$410. The guest is charged MX$1,000 and has MX$1,000 in credit now. The place receives MX$900 now and Mesita MX$100 (with fee collection on; off, the place keeps MX$1,000), and the place owes the guest MX$1,410 in food. Guest: "{Place} · Accepted your bid. MX$1,000 in credits now, MX$410 bonus in 1 hour." |
| 1:18:00 | The MX$410 bonus turns Available (the 5-minute settle cron tells the guest: "Your bonus of MX$410 in credits arrived."). Completed |
| — | If nobody accepts instead: |
| 30:00 | Each owner and editor: "Bid now at 35% · MX$1,350 credit" |
| 55:00 | Each owner and editor: "Last 5 minutes: MX$1,000 at 22%" (the percent is rounded down) |
| 60:00 | Expired. Nothing charged. Guest: "Mesita · No place accepted your bid. Nothing was charged." |

## Unhappy paths

| What goes wrong | What happens | Guest reads | Place reads |
| --- | --- | --- | --- |
| The card is refused at Send | No bid | "Your card was declined. Use another card." | — |
| A picked place stopped taking bids | No bid; the places are named | "Some of these places can't take bids. Pick others." | — |
| The guest already has a live bid | Refused `live_bid`; the phone opens it | "You already have a live bid. Cancel it or wait for it to end." | — |
| Buying is paused | Send and Accept refused `paused` | "Buying credits is paused for now." | "Buying credits is paused for now." |
| Nobody accepts | Expired | "No place accepted in 60 minutes. Nothing was charged." + **Send it again** (same amount, same places) | Expired |
| The guest cancels | Cancelled | "You took the bid back. Nothing was charged." | Accept: "The guest cancelled this bid." |
| The guest cancels while a place is accepting | Refused `not_live` | "A place is accepting your bid right now." | — |
| A new card is refused | The bid keeps its old card | "Your bank refused it" | — |
| A viewer presses Accept | Refused 403 `viewer_only`; Accept is greyed for them | — | "Viewers can't accept." |
| Two places press Accept together | The bid's row lock picks one | — | Loser: "Taken by another place" |
| The card is refused at Accept | Failed, closed for every place | "A place accepted, but your card was declined. Nothing was charged." + push + **Send it again** with the card list open | "The guest's card was declined. This bid is closed." |
| The place's own Stripe refuses | Back to Live for every place | Nothing changes | "Finish connecting Stripe before accepting bids." |
| Mesita aborts before confirming | Back to Live | Nothing changes | "This Accept didn't go through and nothing was charged. The bid is still open: try again." |
| The credit room cannot hold price + bonus | Accept refused; still Live | Nothing changes | "Your credit line has not enough credit available for this bid." |
| The place is closed, vouchers off or card payments off | Accept refused; still Live | Nothing changes | "This place can't accept bids right now." |
| The bank answers "processing" | Stays `accepting`; the webhook, settle cron and minute cron finish it | Live + "A place is accepting your bid…" | "The guest's payment is still going through." |
| The server dies mid-Accept | The settle cron frees it 2 to 7 minutes later, back to Live | Live + "A place is accepting your bid…", then Live | Pressing again: "This Accept didn't go through…" |
| Accept after the hour | Refused `expired` | — | "This bid expired." |
| Refund or dispute after the win | The ticket reads Refunded or Disputed | "Your money went back" / "Your bank is reviewing this charge" | The same status, with a line under the badge; no fee owed on a full refund |
| The guest closes their account with a live bid | Cancelled by the minute cron | — | Cancelled |

## Pushes

| When | To | Words (en) | Sender |
| --- | --- | --- | --- |
| Send | the owner and editors (and Mesita staff seats) of each picked place | "New bid · MX$1,000 at 50% · 60 minutes" | `cron-bid-pushes` |
| Halfway down the fall (35%, 30:00) | same | "Bid now at 35% · MX$1,350 credit" | same |
| Last 5 minutes (55:00) | same | "Last 5 minutes: MX$1,000 at 22%" | same |
| Accepted | the guest | "{Place} · Accepted your bid. MX$1,000 in credits now, MX$410 bonus in 1 hour." | the settler that credited it |
| Bonus landed | the guest | "{Place} · Your bonus of MX$410 in credits arrived." | `cron-wallet-settle` |
| Card refused at Accept | the guest | "{Place} · Your card was declined, so your bid is closed. Nothing was charged." | `business-bid-accept`, else `cron-bid-pushes` |
| Expired | the guest | "Mesita · No place accepted your bid. Nothing was charged." | `cron-bid-pushes` |
| Taken, Cancelled | nobody | the row turns grey in History | — |

Viewers are never pushed, except a seat Mesita staff hold. Switches, recipients and the once-only claims: [The bid pushes](team-pushes.md).

## Beside the other tickets

How a bid compares with a voucher, a visit and a gift (who starts, who confirms, when money moves, the clock, the fee, how each ends, who is told) is the table in [Tickets](../tickets/README.md#voucher-bid-visit-and-gift-side-by-side).
