# Colour

Mesita has one pink, five action colours (one per thing a person does), five status colours (one per colour name of the ticket catalog) and two gradients. Every value lives in `assets/brand/brand.json` `color`; `deno task sync-brand` recomputes each contrast ratio and each oklch-to-sRGB conversion and refuses a wrong one. A colour means one thing: an action colour never shows a status or an error, and a status colour never fills a button.

## Mesita Pink

**`oklch(0.65 0.24 5)`, `#fb2b7b`, one pink everywhere.** It is step 500 of a ramp, `--brand-pink-50` to `--brand-pink-950`, every step inside the sRGB gamut (a chroma push clips unpredictably; check the gamut before changing a step). The working tokens:

- `--brand-pink` (500, 3.66:1 on white): the logo, primary buttons, active states, focus rings.
- `--brand-pink-text` (600, `#e10069`, 4.77:1): pink text and links at body size.
- `--brand-pink-deep` (700, `#bb0056`, 6.47:1): pressed states, pink on a tinted surface, print.

Two darker steps are used as surfaces: 800 wine `#940543` (the guest web's menus: the top menu, the phone header and the bottom bar; Mesita Business's colour, `--wine`; the guest app icon) and 950 plum `#47071f` (Mesita Business's app icon). Mesita Business's side menu is not pink at all: it is ink `#141414`.

**The contrast rule that bites:** pink 500 passes AA only for large text and UI. White on pink needs at least 16px semibold or 19px regular. Pink text at body size is `--brand-pink-text`, never `--brand-pink`.

## Action colours

One colour per thing a person does, in `brand.json` `color.action`. The script writes them as `--action-<role>` and `--action-<role>-foreground` into `assets/brand/tokens.css` and each web app's BRAND-TOKENS block, and as `BRAND_ACTIONS` in `brand-data.ts`. The phone draws the same values from `colors.prepay`, `colors.payBill`, `colors.bid` and `colors.reserve` in `apps/mobile/shared/src/theme.ts`.

| Role | Means | Fill | Words on it | Contrast | Where |
| --- | --- | --- | --- | --- | --- |
| `buy-credits` | Money that works for the guest: buying credits ahead and the bonus that comes with them | green `#00d66f` | ink `#0a0a0a`, never white | 10.23:1 | The Buy Credits tile, its modal, its button on a place row, the offer boxes that sell credits |
| `pay-bill` | Paying the bill of a visit happening now | black `#0a0a0a` | white | 19.8:1 | The Pay Bill tile (a white circle behind its QR), its modal, the Pay button on a place row |
| `bid-credits` | Bidding: the guest names an amount, places answer with a bonus | blue `#2563eb` | white | 5.17:1 | The Bid Credits tile, Send bid, the live bid's card, the Pick places pins |
| `reserve` | Booking a table for later | red `#da3743` | white | 4.56:1 | The Reserve button and the reservation pickers |
| `business` | The owner's main action on a Mesita Business page | near-black `#1a0708` (`oklch(0.16 0.035 15)`) | the page ground `#fbf6f7` | 18.21:1 | Mesita Business's primary buttons (Save, Continue, sign in) and its ON switches |

Yellow is Premier's colour, not an action colour. Reserve red is never an error: errors use each app's `--destructive`. In web-business the shell, the kit and the Monitor frame draw their main actions and ON switches with `bg-action-business text-action-business-foreground`. There the role is the wine `#940543` on white (Pato's canvas, 2026-12-11), set under the generated block of its `globals.css`, and the phone's Business side (`businessColors` in `apps/mobile/shared/src/theme.ts`).

## Status colours

One per colour name of the ticket status catalog, in `brand.json` `color.status`. The names and their order are `STATUS_COLORS` in `packages/place-profile/src/lib/ticket-catalog.ts`; the script reads the catalog and refuses a difference. Which status wears which colour is [Tickets](../tickets/README.md). Each is a soft fill with darker words, written as `--status-<colour>` and `--status-<colour>-foreground` and as `BRAND_STATUSES`.

| Colour | Fill / words | Contrast | Means | Examples |
| --- | --- | --- | --- | --- |
| green | `#dcfce7` / `#016630` | 6.49:1 | It worked | Confirmed, Completed, Received |
| amber | `#fef3c6` / `#7b3306` | 8.13:1 | Waiting on someone | Pending, In progress, Processing, Sent |
| blue | `#dbeafe` / `#193cb8` | 7.23:1 | Under way, nothing for the person to do | Calling, Paid, bonus pending |
| grey | `#efefef` / `#5d5d5d` | 5.73:1 | Over, nothing lost | Cancelled and Expired reservations, Refunded, Taken back |
| red | `#ffe2e2` / `#9f0712` | 6.85:1 | Did not go through, or in question | Declined, Failed, Disputed, a Cancelled visit |

Admin draws them with the kit's `StatusChip`; Mesita Business with `StatusBox` (`components/place-manage/VoucherBadge.tsx`). A status is never an action: Reserve is the action colour, red Declined is a status.

## Gradients

- `--gradient-pink` (class `.bg-pink-gradient`): the primary call to action and brand surfaces, 135°.
- `--gradient-brand` (class `.bg-brand`): a three-stop wash for full-bleed panels and tiles.

Both are snapped to the sRGB chroma ceiling. The two consoles define both classes; the landing defines `.bg-pink-gradient` only. Inside the guest scopes (`.guest-web`, and the consoles' `.member-phone` frame) the gradients turn to ink. No app defines `.btn-primary` or a `text-pink-gradient` utility. Never hand-compose `bg-pink-gradient bg-clip-text`: the `background` shorthand resets the clip and the letters disappear.
