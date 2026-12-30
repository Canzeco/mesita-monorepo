# For Investors

**Investors** is a section of [About Mesita](app-and-business.md) (`/mesita#investors`), one tap from the header of every wide page (Pato, 2026-12-30, MESITA-8152). Under "We will raise our seed round soon." it holds two buttons of one size, the pink **Read our thesis**, to `/investors/thesis`, and **Get in Touch**, and then a photo (Pato, 2026-12-29, MESITA-8127). The investors' questions are in the page's one list. `/investors` and `/investors/questions` were pages; they go on to these sections.

## Getting in touch

`InvestorContactDialog.tsx` is one window: **We will soon raise our seed round.**, said as coming and never as open, one line of who we are (Canzeco Inc, a pre-seed Delaware C-Corp; MESITA-7569) and the form: name, email and notes (all three required, because the `reports` table keeps no investor report without a note) and fund (optional). It goes to `consumer-contact-send` with `topic: "investor"`, which files one report, category `investor`, on Admin › Reports as **Investors** ([Reports](../admins/reports.md)). What was typed stays while the window is closed, and the window scrolls on a small phone.

Two things open it, with `openContact("investor")`: the section's **Get in Touch** and the link in the answer about the round. Businesses' Get in Touch opens Write to Mesita ([The frame](frame.md)).

## What the pages say and never say

**The page sells.** Pato, 2026-12-25: "FUCK THE WHAT IS BUILD AND WHAT IS NOT PROVEN. WE ARE SELLING". It states no traction, return or forecast. Since Thesis 9.0 the thesis states no figure at all: it says Mesita earns a fee when a customer pays a place and a difference when Mesita buys first, and names no percent. Mesita Capital is a purchase, never a loan to the place; the thesis and a question both say so.

**Texts that do not resolve.** Outside production `i18n/config.ts` warns on the console when a key is missing or names an object instead of a string: six card names once shipped as raw keys with every check green (MESITA-7798).

**Capital letters.** A heading is a sentence and is written as one, with one capital and a period. In English only buttons are in title case (Get in Touch); Pato, 2026-12-25: "don't abuse with the capital letters, use right spelling".

## The thesis

`/investors/thesis` prints the text of `thesis/thesis.md`, **Mesita Thesis** 9.1 (versions are listed at its end). It is **one thesis**, "Independent restaurants need a prepayment platform." (Pato, 2026-12-29, MESITA-8143), and it answers "Why Mesita?". Pato reviews the thesis himself, in chat first; the file and this page change on his word, together.

Pato plans several theses, and `thesis/` holds all of them, one file each. Only the first is printed. The other four are drafts: `go-to-market.md` ("Mesita GTM: Prepaid Cards, Discovery Marketplace, Mesita Capital.", the three crusades that were part two until 9.0), `bids.md` ("Consumer bids can end restaurant deadweight loss."), `magnetic-customers.md` ("Smart restaurants give magnetic customers better prices."), and `customers-tomorrow.md`, which holds only a line for owners, "Customers tomorrow, paying today.".

`ThesisPage.tsx` draws it: the way back to Investors, "The Mesita thesis", the reading time (counted from the text in the visitor's language, 230 words a minute; `readingTime` in `theses.ts`), then what Mesita is, in grey, the thesis's title, its opening and its headings, in one 680px column with no photo (Pato, 2026-12-29, MESITA-8129). The headings and their paragraphs are listed in `theses.ts`. A script-free crawler reads all of it. `/investors/strategy` was part two; it is a 307 to `/investors/thesis`.

- **What Mesita is**, key `guest.apps.investors.essay.line`: "Mesita is the global discovery and prepayment platform for visiting restaurants, cafes, and bars." Discovery and prepayment are the two things Mesita does; visiting is the purpose. It is a description, not the thesis.
- **The thesis**, keys `guest.apps.investors.thesis.*`. Parts `problem` (fixed costs, uncertain sales), `why` (three reasons: cashflow, wholesale, commitment), `credits` (a dining credit is an amount, not a dish), `prepays`, `trust` (Mesita is fintech and legal tech), `alone` (why it takes a shared platform), `built` (Prepaid Cards, Discovery Marketplace, Mesita Capital), `earns` and `conclusion`.

**Words Pato set** (2026-12-29, in chat). The thesis says **customers**, never guests, and **places**. The reasons are **cashflow, wholesale, commitment**, in that order. No figures, no "presold", no "borrowed" in the title: the loan comparison belongs to Mesita Capital only. The thesis never says Mesita Capital brings customers, and never uses "Capital that comes with customers", inKind's headline. It names Mesita as **fintech and legal tech** (Pato, 2026-12-29, MESITA-8146, which reverses "never legal tech"): legal tech because Mesita makes places keep their word to customers, with few details. In Spanish a customer is "cliente", the reasons are "Flujo de efectivo", "Mayoreo" and "Compromiso", and Prepaid Cards, Discovery Marketplace, Mesita Capital and bids stay in English.

`Words` in `ThesisPage.tsx` puts a name in bold where a paragraph opens on one (the three reasons and the three things built): the first sentence, up to its period. The paragraphs are `named` in `theses.ts`; the text itself is plain, so an admin override stays plain.

**Where it differs from what is built.** The thesis names the Discovery Marketplace as a product with reservations, a social layer, an assistant and bids; today Discovery is inside Me in the phone app ([The phone apps](../mobile-app/two-apps.md)). An advance recorded today has a face of twice what Mesita paid unless one is typed ([Special vouchers](../vouchers/special.md), [Credit lines](../admins/credit-lines-and-people.md)). Like the Mesita page, the thesis sells.

Versions 3.0 to 8.3 are in the file's git history: a single thesis under Why, How, What and The result, then "Prepaid beats borrowed" in two parts.
