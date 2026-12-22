# Diagrams

How each thing in Mesita starts, moves and ends. Each diagram is its own Mermaid file (`.mmd`): text anyone can edit, with its title and description inside, drawn by GitHub when opened (or paste it in mermaid.live). The `.md` page beside it holds the rules a diagram cannot show. The full explanation is in [Docs](../README.md), linked from each file; where the two disagree, the code is the fact and both are fixed. A change to the code behind a lifecycle updates its diagram in the same pull request: CI (`.github/workflows/closes.yml`) knows which code moves which diagram and stops the merge otherwise.

| Page | Diagram files | What it follows |
| --- | --- | --- |
| [Place](place.md) | [place.mmd](place.mmd) · [place-closing.mmd](place-closing.mmd) | The whole Mesita place: its profile, its owner, the Commerce account inside it, and closing |
| [Commerce account](commerce-account.md) | [commerce-account.mmd](commerce-account.mmd) | The part of a place that sells, from connecting Stripe to the next account after it |
| [Reservation](reservation.md) | [reservation.mmd](reservation.mmd) | A table, from the guest's request to four hours after the meal |
| [Memo](memo.md) | [memo.mmd](memo.mmd) · [memo-agent.mmd](memo-agent.mmd) | The AI agent in the guest app and on mesita.ai: a chat up to the table, and its tools and access |
| [Visit](visit.md) | [visit.mmd](visit.mmd) · [visit-paying.mmd](visit-paying.mmd) | A bill paid at the table, from the QR to the receipt |
| [Voucher](voucher.md) | [voucher.mmd](voucher.mmd) · [voucher-credit.mmd](voucher-credit.mmd) | Credit bought ahead, from the card to the bonus |
| [Bid](bid.md) | [bid.mmd](bid.mmd) | Cash offered to several places, from Send to the winner |
| [Refund](refund.md) | [refund.mmd](refund.mmd) | A guest's locked credit after a place's Commerce account ends, from the locked card to their bank |
| [Money](money.md) | [money.mmd](money.mmd) · [money-proposed.mmd](money-proposed.mmd) | Who holds which Stripe account and every way money moves: today's flows, and the proposed ones apart |
| [Referral](referral.md) | [referral.mmd](referral.mmd) · [referral-commission.mmd](referral-commission.mmd) · [referral-ticket.mmd](referral-ticket.mmd) · [referral-bank-account.mmd](referral-bank-account.mmd) | A code, the place it brings in, and the referrer's money |

A guest has four tickets: voucher, bid, visit and refund. A reservation is shown beside them and is not a ticket; a referrer also sees one Referral ticket for each payment made with their code, in Me › Referrals.

How to read them: a box is a status, an arrow is what moves it, a dotted arrow is an exception. The words people read are in the tables when they differ from the stored ones.
