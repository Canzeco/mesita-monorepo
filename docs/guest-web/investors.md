# For Investors

**Investors** is a section of [About Mesita](app-and-business.md) (`/mesita#investors`), linked at the foot of Products and About (Pato, 2026-12-30, MESITA-8156; in the header for a few hours before). Under "We will raise our seed round soon." it holds two buttons of one size, the pink **Read our thesis**, to `/investors/thesis`, and **Contact**, and no photo (Pato, 2026-12-30). The investors' questions are in the page's one list. `/investors` and `/investors/questions` were pages; they go on to these sections.

## Getting in touch

`InvestorContactDialog.tsx` is one window: **We will soon raise our seed round.**, said as coming and never as open, one line of who we are (Canzeco Inc, a pre-seed Delaware C-Corp; MESITA-7569) and the form: name, email and notes (all three required, because the `reports` table keeps no investor report without a note) and fund (optional). It goes to `consumer-contact-send` with `topic: "investor"`, which files one report, category `investor`, on Admin › Reports as **Investors** ([Reports](../admins/reports.md)). What was typed stays while the window is closed, and the window scrolls on a small phone.

Two things open it, with `openContact("investor")`: the section's **Contact** and the link in the answer about the round. Businesses' Contact opens Write to Mesita ([The frame](frame.md)).

## What the pages say and never say

**The page sells.** Pato, 2026-12-25: "FUCK THE WHAT IS BUILD AND WHAT IS NOT PROVEN. WE ARE SELLING". It states no traction, return or forecast. Since Thesis 9.0 the thesis states no figure at all. Mesita Capital is a purchase, never a loan to the place; a question says so.

**Texts that do not resolve.** Outside production `i18n/config.ts` warns on the console when a key is missing or names an object instead of a string: six card names once shipped as raw keys with every check green (MESITA-7798).

**Capital letters.** A heading is a sentence and is written as one, with one capital and a period. In English only buttons are in title case (Contact); Pato, 2026-12-25: "don't abuse with the capital letters, use right spelling".

## The thesis

`/investors/thesis` prints the text of `thesis/thesis.md`, **Mesita Thesis** 12.0 (versions are listed at its end), written by Pato (2027-01-02, MESITA-8253). It is one bet, "Independent restaurants and cafes need a prepayment platform.", as 9.1 was. Pato reviews the thesis himself; the file and this page change on his word, together.

`thesis/` holds six theses, one file each, and only the first is printed. The others are saved: `go-to-market.md` ("Mesita GTM: Prepaid Cards, Discovery Marketplace, Mesita Capital, Mesita Bids."), `bids.md` ("Consumer bids can end restaurant deadweight loss."), `magnetic-customers.md` ("Smart restaurants give magnetic customers better prices."), `customers-tomorrow.md`, which holds only a line for owners, "Customers tomorrow, paying today.", and `prepayments.md`, the full text of Thesis 9.1, the same bet in its earlier words, printed until 10.0.

`ThesisPage.tsx` draws it: the way back to Investors, "Mesita Thesis", the reading time (counted from the text in the visitor's language, 230 words a minute; `readingTime` in `theses.ts`), then the bet, its opening and the five parts, in one 680px column with no photo (Pato, 2026-12-29, MESITA-8129). A script-free crawler reads all of it. `/investors/strategy` was part two; it is a 307 to `/investors/thesis`.

The words are `guest.apps.investors.thesis.*`: `line` (the bet), `lede.p1` and `lede.p2` (the chains are prepaid and independent places are not; the four steps), then a title and its paragraphs for each part. `PARTS` in `theses.ts` lists the paragraphs; one that opens in bold is two strings, `lead` and `text`.

1. `problem`: costs are fixed and paid before anything is sold, sales are not, and a loan adds one more fixed cost and brings no customers.
2. `why`: a prepayment gives a place three things, `cashflow`, `wholesale` and `commitment`.
3. `built`: the three systems Mesita builds on prepayments, `guide` (how a customer finds a place), `wallet` (how a customer prepays it) and `capital` (how Mesita prepays it itself, a purchase repaid in food and drink).
4. `platforms`: the two consumer apps. The Mesita Mini App (`mini`) is the Wallet for one place; the Mesita App (`app`) is the Guide and the Wallet together. There are two (`two`) because a place promotes only an app that shows nobody else, and the order is the go-to-market: the Mini App `first`, sold by the place at the table, then the Mesita App (`second`), which opens to a city that is already inside.
5. `conclusion`: a bank brings money and a debt, a prepayment brings money and the customer.

**Words Pato set.** The thesis says **customers** and **people**, never guests, and **places**. Its opening calls Mesita "the global discovery and prepayment platform for visiting restaurants and cafes"; About Mesita's sentence and the pitch's say "prepay". The three reasons are one word each, Cashflow, Wholesale and Commitment, and stay in English in Spanish, as the product names do. The apps carry the word app: Mesita Mini App and Mesita App. No figures. It never uses "Capital that comes with customers", inKind's headline. In Spanish a customer is "cliente".

**Where it differs from what is built.** The thesis's Mesita Mini App is the app the repo calls Mesita Wallet, only the wallet, and its Mesita App is Mesita, guide and wallet ([The phone apps](../mobile-app/two-apps.md)); neither is in a store, the Mini App does not yet open on one place from its QR, and Mesita Capital is not built. The thesis names no cashback and no card payment of the bill inside Mesita: credits pay first and the rest is paid the way the place already takes it. Mesita Bids left the printed thesis with 12.0; bids were built and deleted ([Gone for good](../operations/gone.md)). An advance recorded today has a face of twice what Mesita paid unless one is typed ([Mesita Capital](../credit-lines/mesita-capital.md), [Credit lines](../admins/credit-lines-and-people.md)). Like the Mesita page, the thesis sells.
