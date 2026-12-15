# Diagrams

One picture per lifecycle: how each thing in Mesita starts, moves and ends. Each file is a diagram and the few rules a picture cannot show. The full explanation is in [Docs](../docs/README.md), linked from each file; where the two disagree, the code is the fact and both are fixed.

| Diagram | What it follows |
| --- | --- |
| [Place](place.md) | The whole Mesita place: its profile, owner, Stripe account, Credit Account, credit lines and closing |
| [Reservation](reservation.md) | A table, from the guest's request to four hours after the meal |
| [Visit](visit.md) | A bill paid at the table, from the QR to the receipt |
| [Voucher](voucher.md) | Credit bought ahead, from the card to the bonus |
| [Bid](bid.md) | Cash offered to several places, from Send to the winner |
| [Refund](refund.md) | What a closed place owes its guests, and how they are paid |
| [Referral](referral.md) | A code, the place it brings in, and the referrer's money |

How to read them: a box is a status, an arrow is what moves it, a dotted arrow is an exception. The words people read are in the tables when they differ from the stored ones.
