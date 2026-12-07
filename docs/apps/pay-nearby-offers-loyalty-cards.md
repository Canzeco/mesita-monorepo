# Pay is Prepay | Pay Bill, a black Send Gift, then Nearby Offers | Loyalty Cards (MESITA-4765, 2026-11-23)

**This wins over every older line on this page about Pay's buttons below the two tiles, Explore Offers and the Loyalty Cards box on Pay.** Pato (/plan-design-review D1–D6): "Send gift below in dark 100%. then … one menu with two sections (Nearby Offers) (Loyalty Cards)".

- **Pay tab** (`/pay`): Mesita Wallet header, any Pending Tickets, then **Prepay & Get Bonus** (green) | **Pay Bill** (purple), 112px each, unchanged. Under them **Send Gift**: one full-width black 56px bar, white gift icon and word (opens `/wallet/send`). The Explore Offers button is gone.
- **The switch**: the Offers page's grey segmented control (MESITA-4737), 48px, **Nearby Offers** | **Loyalty Cards**, words only, arrow keys move. The chosen tab's rows sit in one white bordered box under it, no title strip.
- **Opens on Nearby Offers** always. Switching replaces the address (`/pay?tab=cards` for Loyalty Cards), so Back from a place lands on the tab left; a fresh Pay tap opens Nearby Offers. (`?tab=<id>` is still the old bill reload, forwarded.)
- **Nearby Offers**: Explore Offers' rows inline: every place with an offer (Loyalty Cards On and a voucher, a Back rate or a Story credit), nearest first, each with its offer boxes; a row opens the place's Offers on its first offer. No search bar, no location box, no Loyalty Cards section. The "See offers near you" card (Use my location | Not now) sits on top until answered; located with none: "No offers near you yet"; not located with none: "Turn on location to see offers near you"; a failed read: "Couldn't load the places. Try again". Rows come from the places Pay already reads (`consumer-pay-places-list`), no extra call.
- **Loyalty Cards**: only the guest's cards (each with its pending box), then Add Loyalty Card; with no card, that row alone. Nearby places no longer lead this box.
- **/wallet/buy** is Prepay only (no param needed); `?offers=any` forwards to `/pay`.
- **Loading**: the frame's bones are the two tiles, the bar, the switch and three rows; the page paints whole once every read answers (MESITA-4586).
