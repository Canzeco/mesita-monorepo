# 2. Sign the Credit Account

The Credit Account is the credits agreement a place's owner signs once per place, after Stripe and before its first credit line.

- **Where the text lives.** Table `credit_account_terms`, one row per version (`version`, `text`, `sha256` tied to the text by a CHECK, `created_at`, `created_by`, an identity `seq`); the current version is the highest `seq`. A trigger (`internal.credit_account_terms_frozen`) refuses every update, delete and truncate: a signed text is legal record, and a new text is a new row. RLS has no policy; only Edge Functions read it. The table survives a database reset (`admin_reset_preserve`). The first row, `package-2026-12`, is the text places already signed, byte for byte.
- **Signing.** `business-loyalty-cards-contract-sign` reads the current row, checks its hash, and stores the signer, version, text hash, IP and user agent in `loyalty_cards_contracts`. It answers 409 `needs_stripe` until `stripe_ready`; a signature at the current version answers `already_signed` before Stripe is read. Stripe is read fresh, so an owner who just finished Stripe onboarding signs at once.
- **The in-app signature is the signature for Genesis.** DocuSign is not built; it waits on the lawyer's text and an account.
- **A new version.** One reviewed insert of a new row, no deploy. From then on a place signed at an older version reads unsigned: offers already on stay on, a credit line request answers `needs_contract`, and the owner signs the new text. "View agreement" shows the text the signature's hash names.
