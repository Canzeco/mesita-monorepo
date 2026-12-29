# For Investors

**Investors** is the fourth section of [the Mesita page](app-and-business.md) (`/mesita#investors`; Pato, 2026-12-28, MESITA-8123). Under "We will raise our seed round soon." it holds one box, a photo with **Get in Touch**, and below it "Read our thesis" and the two titles as links (Pato, 2026-12-29, MESITA-8127), to `/investors/thesis` and `/investors/strategy`. That page says "First thesis" and its reading time, counted from the text in the visitor's language, 230 words a minute (`thesisFacts` in `theses.ts`). The investors' questions are in the page's one list. `/investors` and `/investors/questions` were pages; they go on to these sections.

## Getting in touch

`InvestorContactDialog.tsx` is one window: **We will soon raise our seed round.**, said as coming and never as open, one line of who we are (Canzeco Inc, a pre-seed Delaware C-Corp; MESITA-7569) and the form: name, email and notes (all three required, because the `reports` table keeps no investor report without a note) and fund (optional). It goes to `consumer-contact-send` with `topic: "investor"`, which files one report, category `investor`, on Admin › Reports as **Investors** ([Reports](../admins/reports.md)). What was typed stays while the window is closed, and the window scrolls on a small phone.

Two things open it, with `openContact("investor")`: the section's **Get in Touch** and the link in the answer about the round. Contact, in the header or at the end of the Mesita page, opens Write to Mesita on every page ([The frame](frame.md)).

## What the pages say and never say

**The page sells.** Pato, 2026-12-25: "FUCK THE WHAT IS BUILD AND WHAT IS NOT PROVEN. WE ARE SELLING". It states no traction, return or forecast. Since Thesis 8.0 the thesis does state margins, in Pato's words: Mesita's fee, from `MESITA_FEE_BPS.voucher`, beside "about 3%" for a card terminal, and a spread "from 10% to 30%" on Mesita Capital Prepayments. Mesita Capital is a purchase, never a loan to the place, and a question says so. The second thesis does say Mesita itself will borrow to fund those purchases.

**Texts that do not resolve.** Outside production `i18n/config.ts` warns on the console when a key is missing or names an object instead of a string: six card names once shipped as raw keys with every check green (MESITA-7798).

**Capital letters.** A heading is a sentence and is written as one, with one capital and a period. In English only buttons are in title case (Get in Touch); Pato, 2026-12-25: "don't abuse with the capital letters, use right spelling".

## The two theses

The pages print the text of `thesis/thesis.md`, **Mesita Thesis** 8.0 (MESITA-8104; versions are listed at its end). It is **two theses** (Pato, 2026-12-28: "I think we need two thesis. One for why prepayments and the other for GTM"). Pato reviews the thesis himself, in chat first; the file and these pages change on his word, together.

`ThesisPage.tsx` draws both: `/investors/thesis` is the first, `/investors/strategy` the second (MESITA-8114; before, one page printed both). Each has the way back to For Investors, the title centred over the photo, the text in one 680px column, and at the end a card, **Keep reading**, that opens the other. A crusade's number ("First crusade.") stands in grey over its name; both are one text, split at the first period. The parts and their paragraphs are listed in `theses.ts`, and the Mesita page reads the same titles, so the pages cannot say different things. A script-free crawler reads all of it. An old `/investors/thesis#strategy` link goes on to the second page, in the browser, since a server never sees what follows a #.

- **First thesis**, keys `guest.apps.investors.thesis.*`: **Prepaid beats borrowed: cheaper capital, committed customers.** Parts `problems` (cash, then customers), `solution` (a prepayment solves both: cheaper capital and commitment), `product` (the prepaid card, why a customer loads it, and the two ways a place is prepaid, with what Mesita earns on each) and `outcome`. It is only about prepayments: no discovery, no apps.
- **Second thesis**, keys `guest.apps.investors.strategy.*`: **Win the restaurants, then the customers, then the spread.** An opening, two paragraphs with no heading on why marketplaces fail (`market`), then four crusades, `first` (the Mesita-Mini-App: restaurants bring their own customers), `second` (the Mesita-App: Mesita brings new customers), `third` (Mesita Capital on both apps, funded with debt, and who the page is written for) and `fourth` (only Mesita Capital, said as a choice and not a promise), and `outcome`.

**Words Pato set** (2026-12-28, in chat). The thesis says **customers**, never guests; the first says **places**, the second **restaurants**. The apps are written **Mesita-App** and **Mesita-Mini-App**, hyphenated, in both languages. No "wholesale", no "cheapest", no "no interest", no loyalty cards and no ads. The second thesis does not say "global". In Spanish the spread is "el diferencial", a customer is "cliente", and Discovery, Prepayments, Consumer Prepayments and Mesita Capital Prepayments stay in English.

`Words` in `ThesisPage.tsx` puts each of the two names in bold, in the paragraph that introduces it and nowhere after; the text itself is plain, so an admin override stays plain. The fee is `{{fee}}` in the text and the page fills it from `MESITA_FEE_BPS.voucher`. The other figures are words in the text: "about 3%" and "from 10% to 30%" read no price twin.

**Where it differs from what is built.** The spread of 10% to 30% is the thesis's; an advance recorded today has a face of twice what Mesita paid unless one is typed ([Special vouchers](../vouchers/special.md), [Credit lines](../admins/credit-lines-and-people.md)). A customer on the Mesita-Mini-App holding the same account on the Mesita-App, and every Mini restaurant being listed on the Mesita-App, are the plan ([Two apps](../mobile-app/two-apps.md)). Like the Mesita page, the thesis sells.

Versions 3.0 to 7.2, a single thesis under Why, How, What and The result, are in the file's git history, with the empty-table argument, its diagrams and the note on inKind's headline ("Capital that comes with customers."), a line the text no longer uses.
