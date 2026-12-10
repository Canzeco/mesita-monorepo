# B2. Colour — pink, actions, statuses, gradients

**Mesita Pink `oklch(0.65 0.24 5)` / `#fb2b7b`, one pink everywhere.** Ramp `--brand-pink-50…950`, every step inside the sRGB gamut (chroma pushes clip unpredictably — check before changing). Working tokens: `--brand-pink` (500, 3.66:1 — logo, primary buttons, active states, focus rings) · `--brand-pink-text` (600 `#e10069`, 4.77:1 — pink text and links at body size) · `--brand-pink-deep` (700 `#bb0056`, 6.47:1 — pressed, pink on tinted, print).

**The contrast rule that bites:** 500 passes AA only for LARGE text and UI — white on pink needs ≥16px semibold (or ≥19px regular); body-size pink text uses `--brand-pink-text`, never `--brand-pink`.

## Action colours — one colour per thing a person does

`brand.json` `color.action`. An action colour never carries a status or an error. `deno task sync-brand` recomputes every contrast and every oklch to sRGB value and refuses a wrong one, then writes `--action-<role>` and `--action-<role>-foreground` into `assets/brand/tokens.css` and each web app's BRAND-TOKENS block, and `BRAND_ACTIONS` into each app's `components/brand/brand-data.ts`. The phone draws the same values from `colors.prepay`, `colors.payBill`, `colors.bid` and `colors.reserve` in `apps/mobile/src/theme.ts`. web-business reads its role: the Business shell, kit and Monitor frame draw their main actions and ON switches with `bg-action-business text-action-business-foreground`.

| Role | Means | Fill | Words on it | Contrast | Where |
| --- | --- | --- | --- | --- | --- |
| `buy-credits` | Money that works for the guest: buying credits ahead and the bonus that comes with them | green `#00d66f` | ink `#0a0a0a`, never white | 10.23:1 | The Buy Credits tile, its modal, its button on a place row, the offer boxes that sell credits |
| `pay-bill` | Paying at the table: the bill of a visit that is happening now | black `#0a0a0a` (sky blue `#38bdf8` until MESITA-6548) | white `#ffffff` | 19.8:1 | The Pay Bill tile (a white circle behind its QR), its modal, the Pay button on a place row |
| `bid-credits` | Bidding for credits: the guest names an amount, places answer with a bonus | blue `#2563eb` | white `#ffffff` | 5.17:1 | The Bid Credits tile, Send bid, the live bid's card, the Pick places pins. Yellow is Premier's, red is Reserve's |
| `reserve` | Booking a table for later | red `#da3743` | white `#ffffff` | 4.56:1 | The Reserve button, the reservation pickers, the Reserve page's step bar. Never an error: that is each app's `--destructive` |
| `business` | The owner's side: the main action of a Mesita Business page | near-black `oklch(0.16 0.035 15)` = `#1a0708` | page ground `oklch(0.978 0.005 15)` = `#fbf6f7` | 18.21:1 | The primary buttons of Mesita Business (Save, Continue, sign in) and its ON switches |

## Status colours — one per colour name of the ticket status catalog

`brand.json` `color.status`; the catalog and its statuses are in [Tickets](../tickets/README.md). Each is a soft fill with darker words on it, written as `--status-<colour>` and `--status-<colour>-foreground` and as `BRAND_STATUSES`. A status colour never marks an action: Reserve is the action colour, red Declined is a status. In web-admin the kit's `StatusChip` draws them; in web-business, `StatusBox`.

- **green** `#dcfce7` / `#016630`, 6.49:1 — it worked (Confirmed, Completed, Received)
- **amber** `#fef3c6` / `#7b3306`, 8.13:1 — waiting on someone (Pending, In progress, Processing, Sent)
- **blue** `#dbeafe` / `#193cb8`, 7.23:1 — under way, nothing for the person to do (Calling, Paid, bonus pending)
- **grey** `#efefef` / `#5d5d5d`, 5.73:1 — over, nothing lost (Cancelled and Expired reservations, Refunded, Taken back)
- **red** `#ffe2e2` / `#9f0712`, 6.85:1 — did not go through or in question (Declined, Failed, Disputed, a Cancelled visit)

## Gradients

`--gradient-pink` (CTA — `.bg-pink-gradient`) · `--gradient-brand` (three-stop wash — `.bg-brand`), both snapped to the sRGB chroma ceiling, in the two consoles' `globals.css`. No app defines `.btn-primary` or a `text-pink-gradient` utility (the names survive only as a label on admin's `/brand` page); never hand-compose `bg-pink-gradient bg-clip-text` (the shorthand resets the clip and the glyphs go invisible).
