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

`/investors/thesis` prints the text of `thesis/thesis.md`, **Mesita Thesis** 11.2 (versions are listed at its end), written by Pato (2026-12-30, MESITA-8187). It is built on two independent pillars, discovery and prepayments, which together make one app and two businesses possible. Pato reviews the thesis himself; the file and this page change on his word, together.

`thesis/` holds six theses, one file each, and only the first is printed. The others are saved: `go-to-market.md` ("Mesita GTM: Prepaid Cards, Discovery Marketplace, Mesita Capital, Mesita Bids."), `bids.md` ("Consumer bids can end restaurant deadweight loss."), `magnetic-customers.md` ("Smart restaurants give magnetic customers better prices."), `customers-tomorrow.md`, which holds only a line for owners, "Customers tomorrow, paying today.", and `prepayments.md` ("Independent restaurants need a prepayment platform."), the full text of Thesis 9.1, which was the printed one until 10.0.

`ThesisPage.tsx` draws it: the way back to Investors, "Mesita Thesis", the reading time (counted from the text in the visitor's language, 230 words a minute; `readingTime` in `theses.ts`), then what Mesita is, the two pillars, the five products and the conclusion, in one 680px column with no photo (Pato, 2026-12-29, MESITA-8129). A script-free crawler reads all of it. `/investors/strategy` was part two; it is a 307 to `/investors/thesis`.

The words are `guest.apps.investors.thesis.*`: `line` (what Mesita is), `lede` (the two pillars), then a title and one paragraph for each part:

1. `guide`: people need a super guide, with five principles: quantity, quality, interface, autonomy (AI builds and updates every profile) and searchability (a person, an API or an AI agent can query every place). A pillar.
2. `wallet`: independent places need prepayments. The other pillar.
3. `app`: the Mesita App, built on both, is one channel for discovery and prepayments, with reservations and gifts. Prepay is discovery's business model.
4. `capital`: built on the app, Mesita prepays first by buying a place's credits, and brings the customers.
5. `bids`: built on the app, a customer offers an amount to several places and the first to accept wins ([Bids](../bids/README.md)).
6. `conclusion`: two pillars, one app, two businesses. Mesita starts with the Wallet, because restaurants bring their own customers, and then the Guide.

**Words Pato set.** The thesis says **customers** and **people**, never guests, and **places**. Its line is "discovery and prepay platform for visiting restaurants and cafes", the same sentence as About Mesita's and the pitch's. No figures. It never uses "Capital that comes with customers", inKind's headline; Capital's title is Pato's "Liquidity that comes with customers." In Spanish a customer is "cliente", and the product names and "bid" stay in English.

**Where it differs from what is built.** The Mesita app, the guide and the wallet in one, is in no store, and Mesita Capital is not built. Bids are built and switched off ([Bids](../bids/launching-bids.md)); the page says so at the end of its Mesita Bids part ("Mesita Bids is not available yet."), a sentence `thesis/thesis.md` does not have. There is no public API or MCP for agents yet ([Future](../future/README.md)). An advance recorded today has a face of twice what Mesita paid unless one is typed ([Mesita Capital](../credit-lines/mesita-capital.md), [Credit lines](../admins/credit-lines-and-people.md)). Like the Mesita page, the thesis sells.
