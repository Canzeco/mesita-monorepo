# For Investors

**Investors** is the fourth section of [the Mesita page](app-and-business.md) (`/mesita#investors`; Pato, 2026-12-28, MESITA-8123). Under "We will raise our seed round soon." it holds two buttons of one size, the pink **Read our thesis**, to `/investors/thesis`, and **Get in Touch**, and then a photo (Pato, 2026-12-29, MESITA-8127). The investors' questions are in the page's one list. `/investors` and `/investors/questions` were pages; they go on to these sections.

## Getting in touch

`InvestorContactDialog.tsx` is one window: **We will soon raise our seed round.**, said as coming and never as open, one line of who we are (Canzeco Inc, a pre-seed Delaware C-Corp; MESITA-7569) and the form: name, email and notes (all three required, because the `reports` table keeps no investor report without a note) and fund (optional). It goes to `consumer-contact-send` with `topic: "investor"`, which files one report, category `investor`, on Admin › Reports as **Investors** ([Reports](../admins/reports.md)). What was typed stays while the window is closed, and the window scrolls on a small phone.

Two things open it, with `openContact("investor")`: the section's **Get in Touch** and the link in the answer about the round. Contact, in the header of the other pages, opens Write to Mesita on every page ([The frame](frame.md)).

## What the pages say and never say

**The page sells.** Pato, 2026-12-25: "FUCK THE WHAT IS BUILD AND WHAT IS NOT PROVEN. WE ARE SELLING". It states no traction, return or forecast. Since Thesis 8.0 the thesis does state margins, in Pato's words: Mesita's fee, from `MESITA_FEE_BPS.voucher`, beside "about 3%" for a card terminal, and a spread "from 10% to 30%" on Mesita Capital Prepayments. Mesita Capital is a purchase, never a loan to the place, and a question says so. Part two does say Mesita itself will borrow to fund those purchases.

**Texts that do not resolve.** Outside production `i18n/config.ts` warns on the console when a key is missing or names an object instead of a string: six card names once shipped as raw keys with every check green (MESITA-7798).

**Capital letters.** A heading is a sentence and is written as one, with one capital and a period. In English only buttons are in title case (Get in Touch); Pato, 2026-12-25: "don't abuse with the capital letters, use right spelling".

## The thesis

`/investors/thesis` prints the text of `thesis/thesis.md`, **Mesita Thesis** 8.1 (versions are listed at its end). It is **one thesis in two parts** (Pato, 2026-12-29, MESITA-8127: "part one up, part two below, but only one thesis"; it was two theses, each on its page, from MESITA-8104). Pato reviews the thesis himself, in chat first; the file and this page change on his word, together.

`ThesisPage.tsx` draws it: the way back to Investors, "The Mesita thesis", the reading time (counted from the text in the visitor's language, 230 words a minute; `readingTime` in `theses.ts`), then each part, with no photo (Pato, 2026-12-29, MESITA-8129): "Part one." or "Part two." in grey over its title, and its text in one 680px column. A crusade's number ("First crusade.") stands in grey over its name; both are one text, split at the first period. The headings and their paragraphs are listed in `theses.ts`. A script-free crawler reads all of it. `/investors/strategy` was the second thesis's page; it is a 307 to `/investors/thesis#strategy`, part two.

- **Part one**, keys `guest.apps.investors.thesis.*`: **Prepaid beats borrowed: cheaper capital, committed customers.** Parts `problems` (cash, then customers), `solution` (a prepayment solves both: cheaper capital and commitment), `product` (the prepaid card, why a customer loads it, and the two ways a place is prepaid, with what Mesita earns on each) and `outcome`. It is only about prepayments: no discovery, no apps.
- **Part two**, keys `guest.apps.investors.strategy.*`: **Win the restaurants, then the customers, then the spread.** An opening, two paragraphs with no heading on why marketplaces fail (`market`), then three crusades, `first` (the app starts with Prepayments, with Discovery in the background: restaurants bring their own customers), `second` (Discovery comes to the front of the same app: Mesita brings new customers), `third` (Mesita Capital, funded with debt, and who the page is written for), and `outcome`. Prepayments are never turned off, and the thesis never says they will be (Pato, 2026-12-29, MESITA-8131).

**Words Pato set** (2026-12-28, in chat). The thesis says **customers**, never guests; part one says **places**, part two **restaurants**. The app is written **Mesita-App**, hyphenated, in both languages; there is only one (2026-12-29, MESITA-8130). No "wholesale", no "cheapest", no "no interest", no loyalty cards and no ads. Part two does not say "global". In Spanish the spread is "el diferencial", a customer is "cliente", and Discovery, Prepayments, Consumer Prepayments and Mesita Capital Prepayments stay in English.

`Words` in `ThesisPage.tsx` puts Consumer Prepayments and Mesita Capital Prepayments in bold, each in the paragraph that introduces it and nowhere after; the text itself is plain, so an admin override stays plain. The fee is `{{fee}}` in the text and the page fills it from `MESITA_FEE_BPS.voucher`. The other figures are words in the text: "about 3%" and "from 10% to 30%" read no price twin.

**Where it differs from what is built.** The spread of 10% to 30% is the thesis's; an advance recorded today has a face of twice what Mesita paid unless one is typed ([Special vouchers](../vouchers/special.md), [Credit lines](../admins/credit-lines-and-people.md)). The second crusade puts Discovery at the front of the app; today it is hidden inside Me ([The phone apps](../mobile-app/two-apps.md)). Like the Mesita page, the thesis sells.

Versions 3.0 to 7.2, a single thesis under Why, How, What and The result, are in the file's git history, with the empty-table argument, its diagrams and the note on inKind's headline ("Capital that comes with customers."), a line the text no longer uses.
