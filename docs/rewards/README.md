# Rewards

Rewards is a free visits card a place gives its guests. The owner sets one number, how many visits fill the card: 5, 8 or 10. The guest shows the card on each visit, the staff scan it, and the visit counts. When the card is full the place gives the guest whatever it wants: Rewards names no gift. Staff tap Given and the card starts again.

It is a go-to-market door. A place that is not ready for prepayments can still say yes to a free card, and every scan is a guest Mesita now knows. The card carries that place alone: no Home, no Search, no other places.

**State: being built, switched off.** Rewards is one of Mesita's capabilities, the switches that hide a whole product everywhere (`app_config.capabilities_config`, read by `_shared/core/capabilities.ts`), and it is off by default. Every Rewards door reads that switch and refuses while it is off; turning it on is Pato's, on Admin › Capabilities. What is built so far is the model below. The doors, the pictures, the guest's page at rewards.mesita.ai, the wallet passes, the scan in Mesita Service and Business › Rewards each land in their own change (MESITA-7701) and get their page here as they land.

## The rules

1. **One visit a day** per guest per place, on the place's own calendar day. A second scan the same day counts nothing.
2. **A full card counts no more visits** until it is redeemed with Given.
3. **A changed number applies to the next cycle.** A card that is running keeps the number it started with.

Nobody confirms a visit: the scan itself counts it. Leaving a card keeps its count; coming back is the same card.

## What the owner reads

Four numbers, all time: **Members** (guests holding the card now), **Visits** (scans that counted), **Cards filled**, **Rewards given** (full cards marked Given).

## The card

The place's photo, N of M circles filled, the place's name, one QR and "Powered by Mesita" under it. Premier removes that line. The card's code names one guest at one place and never expires by itself, because a wallet pass cannot change its code; it is made so the Pay Bill scan can later read the same code ([Pay bill](../pay-bill/README.md)).

## Words

The product is **Rewards**, the thing a guest holds is the **card**, a counted scan is a **visit**, and the staff's tap on a full card is **Given**. A voucher's or a bid's extra credit is still a bonus, never a reward ([Banned words](../vocabulary/banned.md)).

## Topics

- [The model](model.md)

What is still only a plan, credits on the card and a price to remove the Mesita line, is in [Loyalty cards](../future/loyalty-cards.md).
