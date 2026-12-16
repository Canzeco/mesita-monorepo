# Sign the Credit Account

The Credit Account is the credits agreement between a place and Mesita. Each owner signs it once per [Commerce account](commerce-accounts.md), after Stripe is connected and before the first credit line request. It says that the credit guests buy at the place is the place's debt, and that refunds and card disputes are carried by the place. In code and tables it keeps its older name, the Loyalty Cards contract.

## Who signs, and when

- The place's owner signs, or Mesita staff on the owner's behalf. It is step 2 of the onboarding steps on Business › Commerce ([Business app](../business-app/README.md)).
- Stripe comes first. A new signature answers 409 `needs_stripe` until the place's Stripe account charges in the payments mode (`stripe_ready`, [Stripe Connect](../stripe-connect/README.md)). Stripe is asked fresh, so an owner who has just finished Stripe's onboarding can sign at once.
- A place already signed at the current version answers `already_signed` before Stripe is read.
- Signing never turns any offer on. That is the owner's next switch.

## The text

- The text lives in the table `credit_account_terms`, one row per version: `version`, `text`, `sha256` (a CHECK ties it to the text), `created_at`, `created_by`, `requires_guarantor` and an identity `seq`. The current version is the row with the highest `seq`. The first row is `package-2026-12`.
- A signed text is legal record, so the table is frozen: the trigger `internal.credit_account_terms_frozen` refuses every update, delete and truncate. A new text is a new row.
- RLS is on with no policy: only Edge Functions read it. The table survives an Admin database reset (it is a row in `admin_reset_preserve`).

## Signing

`business-loyalty-cards-contract-sign` (`_shared/business/loyalty-cards-contract.ts`) reads the current row, checks its hash, and stores the signature in `loyalty_cards_contracts`: the signer's id, email and role (`owner` or `superadmin`), the version, the hash of the exact text shown, the time, the IP and the user agent. The table is append-only, so a signature is never edited. The row names the Commerce account it was signed for, and each account has at most one live signature: when a new account opens, the place reads as unsigned and the owner signs again.

The in-app signature is the signature. There is no DocuSign: it waits on the lawyer's text and an account.

## A new owner

A new owner is not a new Commerce account. The credit lines, and the credit guests hold, are the place's whoever owns it, in the same account. The signature is the owner's (MESITA-7108). `owner_id` on the signature is the place's owner when it was signed, and `owner_current` says whether they still are; a trigger on the owner's seat keeps it.

While the live signature is a former owner's, the place sells no credit: `wallet_open_purchase` refuses vouchers and bids, guests can't send it a bid, and `business-bid-accept` answers 409 `needs_agreement`. Credit guests already hold works, and the lines and switches stay as they were.

The Credit Account row reads **New owner** and offers Sign. The dialog says how much credit guests hold at the place. Stripe comes first, as for any signature ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)). Signing ends the former owner's row (`end_reason` `new_owner:<version>`), keeps it as the record, and sales resume. The new owner never reads the former owner's email or signature. The database refuses a signature by anyone who is not the owner at that moment.

## The guarantor

A text whose row says `requires_guarantor` needs a second signature, by a person who answers with the company ([The guarantor](the-guarantor.md)). The only row today, `package-2026-12`, says false, so the owner's signature is enough. The text that says true is a [draft](../credits/draft-credit-account.md) waiting for the lawyer.

## A new version

Publishing a new version is one reviewed insert of a new row, with no deploy. From then on a place signed at an older version reads as unsigned:

- offers already on stay on;
- a credit line request answers `needs_contract` ([Request a credit line](request-a-credit-line.md));
- the owner signs the new text, and the door ends the old row and inserts the new one in one call (`loyalty_cards_contract_resign`), keeping the place's offer switches as they were. The answer's `outcome` is `resigned`.

"View agreement" always shows the text the signature's hash names, so an owner sees exactly what they signed.
