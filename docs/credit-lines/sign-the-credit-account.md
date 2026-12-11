# Sign the Credit Account

The Credit Account is the credits agreement between a place and Mesita. Its owner signs it once per place, after Stripe is connected and before the first credit line request. It says that the credit guests buy at the place is the place's debt, and that refunds and card disputes are carried by the place. In code and tables it keeps its older name, the Loyalty Cards contract.

## Who signs, and when

- The place's owner signs, or Mesita staff on the owner's behalf. It is step 2 of the onboarding steps on Business › Payments ([Business app](../business-app/README.md)).
- Stripe comes first. A new signature answers 409 `needs_stripe` until the place's Stripe account charges in the payments mode (`stripe_ready`, [Stripe Connect](../stripe-connect/README.md)). Stripe is asked fresh, so an owner who has just finished Stripe's onboarding can sign at once.
- A place already signed at the current version answers `already_signed` before Stripe is read.
- Signing never turns any offer on. That is the owner's next switch.

## The text

- The text lives in the table `credit_account_terms`, one row per version: `version`, `text`, `sha256` (a CHECK ties it to the text), `created_at`, `created_by` and an identity `seq`. The current version is the row with the highest `seq`. The first row is `package-2026-12`.
- A signed text is legal record, so the table is frozen: the trigger `internal.credit_account_terms_frozen` refuses every update, delete and truncate. A new text is a new row.
- RLS is on with no policy: only Edge Functions read it. The table survives an Admin database reset (it is a row in `admin_reset_preserve`).

## Signing

`business-loyalty-cards-contract-sign` (`_shared/business/loyalty-cards-contract.ts`) reads the current row, checks its hash, and stores the signature in `loyalty_cards_contracts`: the signer's id, email and role (`owner` or `superadmin`), the version, the hash of the exact text shown, the time, the IP and the user agent. The table is append-only, so a signature is never edited.

The in-app signature is the signature. There is no DocuSign: it waits on the lawyer's text and an account.

## A new version

Publishing a new version is one reviewed insert of a new row, with no deploy. From then on a place signed at an older version reads as unsigned:

- offers already on stay on;
- a credit line request answers `needs_contract` ([Request a credit line](request-a-credit-line.md));
- the owner signs the new text, and the door ends the old row and inserts the new one in one call (`loyalty_cards_contract_resign`), keeping the place's offer switches as they were. The answer's `outcome` is `resigned`.

"View agreement" always shows the text the signature's hash names, so an owner sees exactly what they signed.
