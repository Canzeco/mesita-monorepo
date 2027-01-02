# The bid lifecycle

> **Not in the MVP** (MESITA-8235): bids are [switched off](launching-bids.md). This is how they work when on.

One bid from Send to its end: the states, who moves them, the clock, the money, what goes wrong and who is told. The rules behind each part are in the other topics of this folder.

## The bid in ten lines

1. A guest picks a size, Small Bid (MX$200, +30%) or Big Bid (MX$2,000, +40%; US$10 and US$100 at places in dollars; one currency per bid), and 2 to 20 places, and presses Send bid. The card's bank checks it for MX$0. Nothing is charged.
2. The bid is **Live** for 10 minutes. Its bonus is fixed by its size and never moves.
3. The owner and editors of each picked place are pushed once, at the start.
4. Each place answers **Not now** or **Accept**. Not now is final for that place on that bid.
5. The first place whose Accept (by its owner or an editor) goes through wins. Only then is the guest's card charged, on the winning place's own Stripe account.
6. The guest has the price as credit at once and the bonus 3 hours later: **Paid, bonus pending**, then **Completed**.
7. Once fee collection is on (it is off today), the place receives 95% of the price at the charge and Mesita 5%, and Mesita pays the card fee ([Mesita's fee on bids](mesitas-fee.md)).
8. Every other place reads **Taken by another place**.
9. The bank refuses the card at a place's Accept: that place is out, and the bid stays Live for the places that have not answered; with none left it is **Failed**. Nobody accepts in the 10 minutes, or every place says Not now: **Expired**. The guest takes it back: **Cancelled**. Nothing is charged in any of them.
10. A guest has one live bid at a time.

## States

`wallet_bids.status` stores six steps: `live` · `accepting` · `accepted` · `expired` · `cancelled` · `failed`. Each place's own answer is `wallet_bid_places.answer`: null (nothing yet) · `not_now` · `card_declined` · `accepted`, with `answered_at` and, for Not now, `answered_by`. Refunded and Disputed are read from the won bid's purchase, never stored ([The bid ticket](ticket.md)).

```mermaid
stateDiagram-v2
    [*] --> live: Send bid (card checked for MX$0)
    live --> live: the guest changes the card, or a place says Not now and others are left
    live --> accepting: an owner or editor presses Accept (purchase opened)
    live --> expired: 10 minutes pass, or every place has answered Not now
    live --> cancelled: the guest cancels, or closes the account
    accepting --> accepted: the charge succeeded (credit written)
    accepting --> live: the bank refused the card and another place has not answered
    accepting --> failed: the bank refused the card and no place is left, or the time is up
    accepting --> live: the place's Stripe refused, or the Accept did not finish in 2 minutes
    accepting --> expired: the same, past the 10 minutes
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

A `live` bid past its time reads Expired on every screen before the minute cron writes it. The guest's screen also reads each place's answer: `waiting`, `not_now`, `card_declined`, `accepted`, or `no_answer` once the bid is over and the place never answered (`guestPlaceAnswer` in `_shared/wallet/bid-view.ts`). A place that answered Not now, or whose Accept met a refused card, no longer has the bid in its live list.

## Transitions

| From → to | Who | Door | Guard | Money |
| --- | --- | --- | --- | --- |
| → live | Guest | `consumer-bid-send` → `wallet_bid_open` | flag `bids`; `buying_paused` off; one of the currency's two sizes; 2 to 20 places, each active, in pesos or dollars, all in that one currency, Bids on, not closed, vouchers not off, card payments on, Stripe charging, with a bid of that size left; the guest's own saved card passes the MX$0 check; no other live bid | None |
| live → live (card) | Guest | `consumer-bid-card` → `wallet_bid_set_card` | bid live; the new card passes the MX$0 check | None |
| live → live (Not now) | Owner or editor (or Mesita staff) | `business-bid-decline` → `wallet_bid_decline` | flag; bid live, before its time, sent here; another place has not answered | None |
| live → expired (Not now) | The same | The same | the last place without an answer says Not now (`failure_code = 'no_place_left'`) | None |
| live → cancelled | Guest | `consumer-bid-cancel` → `wallet_bid_cancel` | bid live. Never behind the flag | None |
| live → cancelled | Minute cron | `wallet_bids_expire()` | the guest closed their account | None |
| live → expired | Minute cron | `wallet_bids_expire()`; also Send, Accept and Not now when they find it late | `expires_at` passed | None |
| live → accepting | Owner or editor (or Mesita staff) | `business-bid-accept` → `wallet_bid_accept_open` | flag; `buying_paused` off; place Stripe charging; bid live, before its time, sent here; the place has not answered it; place not closed, vouchers on, card payments on; credit room holds price + bonus | The bid's bonus and the 5% fee written; purchase row opened (`voucher = 'bid'`); nothing charged |
| accepting → accepted | Server | `chargeBidPurchase` → `wallet_bid_accept_close`; or the webhook / settle cron credits, then `wallet_bids_expire()` | the PaymentIntent succeeded | Card charged; price spendable now, bonus in 3 hours |
| accepting → live / failed | Server | `wallet_bid_accept_close` or `wallet_bids_expire()`, both through `internal.wallet_bid_card_declined` | Stripe answered `card_error` (declined, or a bank check nobody is there to pass), or the saved card is gone. That place's answer becomes `card_declined`. Live while time and an unanswered place remain, else failed | PaymentIntent cancelled; nothing charged |
| accepting → live / expired | Server | `wallet_bid_accept_release`; or `wallet_bids_expire()` | the purchase was released `bid_place:*` (the place's Stripe refused, Mesita aborted, or the settle cron's 2-minute limit), or was given up unpaid. The place has no answer written and may accept again | PaymentIntent cancelled first; nothing charged |

The steps of an Accept and the 2-minute limit: [Accepting a bid and the charge](accepting.md).

## A Big Bid, minute by minute

| Clock | What happens |
| --- | --- |
| 0:00 | Send to three places. The bank checks the card for MX$0. Live: MX$2,000 for MX$2,800 of credit. Each owner and editor, within a minute: "New bid · 10 minutes to accept" |
| 2:00 | The first place presses Not now. It is out; the bid stays Live for the other two |
| 4:00 | An owner at the second place presses Accept. The guest is charged MX$2,000 and has MX$2,000 in credit now. The place receives MX$1,900 now and Mesita MX$100 (with fee collection on; off, the place keeps MX$2,000), and the place owes the guest MX$2,800 in food. Guest: "{Place} · Accepted your bid. MX$2,000 in credits now, MX$800 bonus in 3 hours." |
| 3:04:00 | The MX$800 bonus turns Available (the 5-minute settle cron tells the guest: "Your bonus of MX$800 in credits arrived."). Completed |
| — | If nobody accepts instead: |
| 10:00 | Expired. Nothing charged. Guest: "Mesita · No place accepted your bid. Nothing was charged." |

## Unhappy paths

Every refusal and miss, with what the guest and the place read, is [When a bid goes wrong](unhappy-paths.md).

## Pushes

| When | To | Words (en) | Sender |
| --- | --- | --- | --- |
| Send | the owner and editors (and Mesita staff seats) of each picked place | "New bid · 10 minutes to accept" | `cron-bid-pushes` |
| Accepted | the guest | "{Place} · Accepted your bid. MX$2,000 in credits now, MX$800 bonus in 3 hours." | the settler that credited it |
| Bonus landed | the guest | "{Place} · Your bonus of MX$800 in credits arrived." | `cron-wallet-settle` |
| Failed (the card was refused and no place is left) | the guest | "{Place} · Your card was declined, so your bid is closed. Nothing was charged." | `business-bid-accept`, else `cron-bid-pushes` |
| Expired | the guest | "Mesita · No place accepted your bid. Nothing was charged." | `cron-bid-pushes` |
| Not now, a refused card that leaves the bid Live, Taken, Cancelled | nobody | the guest's screen shows each place's answer; the place's row turns grey in History | — |

Viewers are never pushed, except a seat Mesita staff hold. The team gets no reminder after the first push. Switches, recipients and the once-only claims: [The bid pushes](team-pushes.md).

## Beside the other tickets

How a bid compares with a voucher, a visit and a gift (who starts, who confirms, when money moves, the clock, the fee, how each ends, who is told) is the table in [Tickets](../tickets/README.md#voucher-bid-visit-and-gift-side-by-side).
