# When a bid goes wrong

Every way a bid can miss, what happens then, and what the guest and the place read. Nothing is charged in any row except a refund or dispute, which follows a win. The states and who moves them are [The bid lifecycle](lifecycle.md); the Accept's own steps are [Accepting a bid and the charge](accepting.md).

| What goes wrong | What happens | Guest reads | Place reads |
| --- | --- | --- | --- |
| The card is refused at Send | No bid | "Your card was declined. Use another card." | — |
| A picked place stopped taking bids | No bid; the places are named | "Some of these places can't take bids. Pick others." | — |
| A picked place has no bid of that size left | No bid; 409 `place_unavailable` with `reason: "no_bids_left"` and the places | "Some of these places have no bids of this size left. Pick others." | — |
| The guest already has a live bid | Refused `live_bid`; the phone opens it | "You already have a live bid. Cancel it or wait for it to end." | — |
| Buying is paused | Send and Accept refused `paused` | "Buying credits is paused for now." | "Buying credits is paused for now." |
| Nobody accepts in 10 minutes | Expired | No place accepted, nothing was charged; **Send to more places**, or buy a voucher | Expired |
| Every place says Not now | Expired at once, the guest does not wait out the clock | "Every place passed · nothing was charged" | Expired |
| A place presses Accept after its own Not now | Refused 409 `passed` | — | "You passed on this bid." |
| The guest cancels | Cancelled | "You took the bid back. Nothing was charged." | Accept: "The guest cancelled this bid." |
| The guest cancels while a place is accepting | Refused `not_live` | "A place is accepting your bid right now." | — |
| A new card is refused | The bid keeps its old card | "Your bank refused it" | — |
| A viewer presses Accept or Not now | Refused 403 `viewer_only`; the buttons are greyed for them | — | "Viewers can't accept." |
| Two places press Accept together | The bid's row lock picks one | — | Loser: "Taken by another place" |
| The card is refused at a place's Accept | That place is out (`card_declined`) and is not charged there again; the bid is Live again for the places that have not answered | "Your card was declined at a place. You can change the card for the others." | "The guest's card was declined. Nothing was charged, and this bid is closed for your place." |
| The card is refused and no place is left, or the time is up | Failed | "Your card was declined at every place that tried to accept. Nothing was charged." + push | Failed |
| The place's own Stripe refuses | Back to Live for every place, this one included | Nothing changes | "Finish connecting Stripe before accepting bids." |
| Mesita aborts before confirming | Back to Live | Nothing changes | "This Accept didn't go through and nothing was charged. The bid is still open: try again." |
| The credit room cannot hold price + bonus | Accept refused; still Live | Nothing changes | "Your balance limit has no room for this bid right now." |
| The place is closed, vouchers off or card payments off | Accept refused; still Live | Nothing changes | "This place can't accept bids right now." |
| The bank answers "processing" | Stays `accepting`; the webhook, settle cron and minute cron finish it | Live + "A place is accepting your bid…" | "The guest's payment is still going through." |
| The server dies mid-Accept | The settle cron frees it 2 to 7 minutes later, back to Live, or Expired past its time | Live + "A place is accepting your bid…", then Live or Expired | Pressing again: "This Accept didn't go through…" |
| Accept after the 10 minutes | Refused `expired` | — | "This bid expired." |
| Refund or dispute after the win | The ticket reads Refunded or Disputed | "Your money went back" / "Your bank is reviewing this charge" | The same status, with a line under the badge; no fee owed on a full refund |
| The guest closes their account with a live bid | Cancelled by the minute cron | — | Cancelled |
