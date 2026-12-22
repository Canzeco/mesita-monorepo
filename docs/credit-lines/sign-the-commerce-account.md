# Sign the Commerce agreement

The owner signs the **Commerce agreement** to open the place's [Commerce account](commerce-accounts.md), once per account, before anything else on Commerce. The step, its dialog and the signed row all carry that name (Pato, 2026-12-22, MESITA-7661; "Accept the terms" until then); "Commerce account" names the account itself. The agreement is the contract between the place and Mesita: what guests prepay is the place's debt, and refunds and card disputes are carried by the place. **It names no amount:** the [balance limit](README.md) is requested apart, whenever the owner wants (Pato, 2026-12-18, MESITA-7407). In code and tables it keeps its older name, the Loyalty Cards contract.

## Who signs, and when

- The place's owner signs, or Mesita staff on the owner's behalf. It is step 1 of the onboarding steps on Business › Commerce ([Business app](../business-app/README.md)).
- The signature comes before Stripe (Pato, 2026-12-17, MESITA-7260): the door never reads Stripe, so a place whose Stripe is missing or unfinished can sign.
- A place already signed at the current version answers `already_signed`.
- Signing never turns any offer on. That is the owner's next switch.

### The full contract comes later (not built)

Today the owner signs a short agreement in the app, with no identity check (Pato, 2026-12-17: "for the moment don't use docusign"). The full contract replaces them later (MESITA-7243; its human steps are MESITA-7261). The three steps stay the same. Two things change:

- The country comes first, because it picks the contract: [Mexico](../credits/draft-contract-mexico.md), [United States](../credits/draft-contract-united-states.md) or [Canada](../credits/draft-contract-canada.md).
- One person proves who they are, signs through Docusign and owes the debt. In today's terms the place owes it.

The country is where the restaurant is. The app fills it in from the address and the person confirms it, so nobody signs under another country's law; the same country then opens Stripe (filling it in is a proposal). The three contracts have the same business rules, so selling, credit, fees and ending an account work the same everywhere.

**Versions.** Each contract has its own version, at the top of the file and in its first table, so the signed copy says which text it is (Pato, 2026-12-17). Every change to a contract's text adds one: 0.1, 0.2, and after 0.9 comes 0.10. A change to all three moves all three; a change to one moves only that one. Change both places in the same edit. Git keeps the older texts.

The three drafts still write a US$10,000 limit into the text; the lawyer is told it moves out ([For the lawyer](../credits/for-the-lawyer.md)).

## The text

- The text lives in the table `credit_account_terms`, one row per version: `version`, `text`, `sha256` (a CHECK ties it to the text), `created_at`, `created_by`, `requires_guarantor` and an identity `seq`. The current version is the row with the highest `seq`. The first row is `package-2026-12`; `package-2026-12-2` folded the credit line's terms into the agreement; `package-2026-12-3` was short terms in plain words; the one in force is `package-2026-12-4`, the same without any amount.
- A signed text is legal record, so the table is frozen: the trigger `internal.credit_account_terms_frozen` refuses every update, delete and truncate. A new text is a new row.
- RLS is on with no policy: only Edge Functions read it. The table survives an Admin database reset (it is a row in `admin_reset_preserve`).

## Signing

The owner confirms **twice** (`AgreementDialog` in `AgreementRow.tsx`, opened by **Read and sign**). The agreement opens in a box that scrolls; **Sign** stays off until the text was scrolled to its end. Then the box asks "Do you sign this agreement?" with **No** and **Yes, I sign**. Only the second one signs. The phone's sheet has one confirm.

`business-loyalty-cards-contract-sign` (`_shared/business/loyalty-cards-contract.ts`) reads the current row, checks its hash, and stores the signature in `loyalty_cards_contracts`: the signer's id, email and role (`owner` or `superadmin`), the version, the hash of the exact text shown, the time, the IP and the user agent. The table is append-only, so a signature is never edited. The row names the Commerce account it was signed for, and each account has at most one live signature: when a new account opens, the place reads as unsigned and the owner signs again.

The in-app signature is the signature. There is no Docusign in the app yet.

## The currency

The owner picks the restaurant's currency in the same box, under the text: **MX$ MXN**, **US$ USD** or **CA$ CAD**, one per Stripe Connect country (Pato, 2026-12-20, MESITA-7561). The place's current currency, which follows its Google address until then, is the first pick, and "It can't be changed after you sign." sits under the three. The confirm question names it: "Do you sign this agreement, in Mexican pesos?"

Accept sends `currency` with the signature. The door sets `places.currency` first, while `place_currency_open` says nothing locks it, then signs with it, and the signature locks it for good. A currency already locked and different is refused, `409 currency_locked`, and nothing is signed; the same currency is no change. The picker shows only while `business-payments-get` answers `currency_open`; otherwise the box says the currency in one line. Once the place is onboarded it is always fixed.

## A new owner

A new owner is not a new Commerce account. The balance limit, and the balance guests hold, are the place's whoever owns it, in the same account. The signature is the owner's (MESITA-7108). `owner_id` on the signature is the place's owner when it was signed, and `owner_current` says whether they still are; a trigger on the owner's seat keeps it.

While the live signature is a former owner's, the place sells no credit: `wallet_open_purchase` refuses vouchers and bids, guests can't send it a bid, and `business-bid-accept` answers 409 `needs_agreement`. Credit guests already hold works, and the limit and switches stay as they were.

The Commerce account row reads **New owner** and offers Sign. The dialog says how much credit guests hold at the place. Stripe is the new owner's own step, apart ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)). Signing ends the former owner's row (`end_reason` `new_owner:<version>`), keeps it as the record, and sales resume. The new owner never reads the former owner's email or signature. The database refuses a signature by anyone who is not the owner at that moment.

## The guarantor

A text whose row says `requires_guarantor` needs a second signature, by a person who answers with the company ([The guarantor](the-guarantor.md)). Every row today says false, so the owner's signature is enough. The next text is a [draft per country](../credits/README.md) waiting for the lawyer: there, one verified person signs and owes the debt.

## A new version

Publishing a new version is one reviewed insert of a new row, with no deploy. From then on a place signed at an older version reads as unsigned:

- offers already on stay on;
- the owner signs the new text, and the door ends the old row and inserts the new one in one call (`loyalty_cards_contract_resign`), keeping the place's offer switches as they were. The answer's `outcome` is `resigned`.

"View agreement" always shows the text the signature's hash names, so an owner sees exactly what they signed.
