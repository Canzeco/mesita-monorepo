# Sign the Credit Account

The Credit Account is the credits agreement between a place and Mesita. Each owner signs it once per [Commerce account](commerce-accounts.md), after Stripe is connected. It says that the credit guests buy at the place is the place's debt, that the account comes with US$10,000 of credit for that place, and that refunds and card disputes are carried by the place. In code and tables it keeps its older name, the Loyalty Cards contract.

## Who signs, and when

- The place's owner signs, or Mesita staff on the owner's behalf. It is step 2 of the onboarding steps on Business › Commerce ([Business app](../business-app/README.md)).
- Stripe comes first. A new signature answers 409 `needs_stripe` until the place's Stripe account charges in the payments mode (`stripe_ready`, [Stripe Connect](../stripe-connect/README.md)). Stripe is asked fresh, so an owner who has just finished Stripe's onboarding can sign at once.
- A place already signed at the current version answers `already_signed` before Stripe is read.
- Signing never turns any offer on. That is the owner's next switch.

### The planned order (not built)

The new onboarding is three steps (Pato, 2026-12-17, MESITA-7243). Today Stripe comes first and the signature is Mesita's own.

1. **Sign the contract.** The country comes first, because it picks the contract: [Mexico](../credits/draft-contract-mexico.md), [United States](../credits/draft-contract-united-states.md) or [Canada](../credits/draft-contract-canada.md). Then one person proves who they are and signs through Docusign.
2. **Connect Stripe.** They connect the account that receives the money.
3. **Turn on Commerce.** The place starts to sell.

The country is where the restaurant is. The app fills it in from the address and the person confirms it, so nobody signs under another country's law; the same country then opens Stripe (filling it in is a proposal). The three contracts have the same business rules, so selling, credit, fees and ending an account work the same everywhere.

**Versions.** Each contract has its own version, at the top of the file and in its first table, so the signed copy says which text it is (Pato, 2026-12-17). Every change to a contract's text adds one: 0.1, 0.2, and after 0.9 comes 0.10. A change to all three moves all three; a change to one moves only that one. Change both places in the same edit. Git keeps the older texts.

The US$10,000 limit comes with the signature, the same for every place. It has no step or screen of its own. There is one level: nobody sells on a lighter contract with a smaller limit first.

## What the signature brings

One credit line of **US$10,000**, live at once, for this place only; another branch signs its own account and gets its own. In a place that does not sell in US dollars the amount is converted once, at the European Central Bank's rate of the day of the signature, and never changes: at MX$18 a dollar, MX$180,000.

- `place_credit_line_include` writes it, called by the sign door alone. The size is in the function (`INCLUDED_LINE_USD_CENTS` names it for the screens); its terms are `included-2026-12`, which point at the agreement. It counts as accepted at the signature, by the person who signed.
- **One per Commerce account and mode, for ever.** A second call answers the line on record. If Mesita ends it, signing again does not bring another.
- **The rate is read before the signature.** With no rate (`fx_unavailable`, `fx_stale`) nothing is signed and the owner tries again.
- **If the signature is saved and the line is not**, the same button opens the line: the door answers `already_signed` and writes it.
- A new version signed by a place that has its line changes nothing about the line. A place signed before this text that has no included line gets it when it signs again.
- Under a text that asks for a [guarantor](the-guarantor.md), the line waits until that person signs.

## The text

- The text lives in the table `credit_account_terms`, one row per version: `version`, `text`, `sha256` (a CHECK ties it to the text), `created_at`, `created_by`, `requires_guarantor` and an identity `seq`. The current version is the row with the highest `seq`. The first row is `package-2026-12`; the one in force is `package-2026-12-2`, which folds the credit line's terms into the agreement (clauses 3 and 4).
- A signed text is legal record, so the table is frozen: the trigger `internal.credit_account_terms_frozen` refuses every update, delete and truncate. A new text is a new row.
- RLS is on with no policy: only Edge Functions read it. The table survives an Admin database reset (it is a row in `admin_reset_preserve`).

## Signing

`business-loyalty-cards-contract-sign` (`_shared/business/loyalty-cards-contract.ts`) reads the current row, checks its hash, and stores the signature in `loyalty_cards_contracts`: the signer's id, email and role (`owner` or `superadmin`), the version, the hash of the exact text shown, the time, the IP and the user agent. The table is append-only, so a signature is never edited. The row names the Commerce account it was signed for, and each account has at most one live signature: when a new account opens, the place reads as unsigned and the owner signs again.

The in-app signature is the signature. There is no Docusign in the app: it waits on the lawyer's text and a developer account.

## A new owner

A new owner is not a new Commerce account. The credit lines, and the credit guests hold, are the place's whoever owns it, in the same account. The signature is the owner's (MESITA-7108). `owner_id` on the signature is the place's owner when it was signed, and `owner_current` says whether they still are; a trigger on the owner's seat keeps it.

While the live signature is a former owner's, the place sells no credit: `wallet_open_purchase` refuses vouchers and bids, guests can't send it a bid, and `business-bid-accept` answers 409 `needs_agreement`. Credit guests already hold works, and the lines and switches stay as they were.

The Credit Account row reads **New owner** and offers Sign. The dialog says how much credit guests hold at the place. Stripe comes first, as for any signature ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)). Signing ends the former owner's row (`end_reason` `new_owner:<version>`), keeps it as the record, and sales resume. The new owner never reads the former owner's email or signature. The database refuses a signature by anyone who is not the owner at that moment.

## The guarantor

A text whose row says `requires_guarantor` needs a second signature, by a person who answers with the company ([The guarantor](the-guarantor.md)). Both rows today say false, so the owner's signature is enough. The next text is a [draft per country](../credits/README.md) waiting for the lawyer: there, one verified person signs and owes the debt.

## A new version

Publishing a new version is one reviewed insert of a new row, with no deploy. From then on a place signed at an older version reads as unsigned:

- offers already on stay on;
- the owner signs the new text, and the door ends the old row and inserts the new one in one call (`loyalty_cards_contract_resign`), keeping the place's offer switches as they were. The answer's `outcome` is `resigned`.

"View agreement" always shows the text the signature's hash names, so an owner sees exactly what they signed.
