# Rewards

Rewards is a free visits card a place gives its guests. The owner sets one number, how many visits fill the card: 5, 8 or 10. The guest shows the card on each visit, the staff scan it, and the visit counts. When the card is full the place gives the guest whatever it wants, staff tap Given, and the card starts again.

It is a go-to-market door. A place that is not ready for prepayments can still say yes to a free card, and every scan is a guest Mesita now knows. The card carries that place alone: no Home, no Search, no other places. The same page can also show the guest's credits there and pay a bill, built and switched off ([Credits and Pay Bill on the web](pay-page.md)). That one-place page is where [Mesita Mini](../future/mesita-mini.md) starts.

**State: being built, switched on in production since 2026-12-23.** Rewards is one of Mesita's capabilities, the switches that hide a whole product everywhere (`app_config.capabilities_config`, read by `_shared/core/capabilities.ts`), and it is off by default. Turning it on is Pato's, on Admin › Capabilities, and he did (read in production on 2026-12-24: `rewards` is true). Before that it can be opened at a few [test places](doors.md#test-places). Off, no one can get a card and no visit counts, but what a guest holds stays: a full card is still owed. Built: the model, the doors, the card's pictures, the staff's scan, the guest's page, Business › Rewards and Activity › Rewards. The [wallet passes](wallet-passes.md) are built and never opened on a device: they wait on Apple's and Google's accounts (MESITA-7734, MESITA-7735). Still to come (MESITA-7701): the test places on the admin page.

## The rules

1. **One visit a day** per guest per place, on the place's own calendar day. A second scan the same day counts nothing.
2. **A full card counts no more visits** until it is redeemed with Given. It stays owed while the place's card is off and after the guest left. The day a reward is given on a later visit is not also visit 1 of the new card.
3. **A changed number applies to the next cycle.** A card that is running keeps the number it started with.

Nobody confirms a visit: the scan itself counts it. Leaving a card keeps its count; coming back is the same card.

## What the owner sets

Three things, on Business › Rewards:

- **Visits to fill the card:** 5, 8 or 10.
- **The reward, in one line.** Optional, at most 60 characters, empty by default. Empty, the card names no reward.
- **Nearby notice,** on by default: the card shows on the guest's lock screen when they are near the place. It acts once the card is in a [wallet](wallet-passes.md): the pass carries the place's position only while this is on.

There is no "how often" to notify. A wallet tells the guest only when the card really changed (a visit counted, the card filled, the reward given), so there is nothing to set.

## A visit is the umbrella

A **visit** is one fact: this guest came to this place on this day and was scanned. It has up to two parts. The **reward** part is what the scan did to the card: a visit counted, or a full card given. The **bill** part is money paid through Mesita that day ([Pay bill](../pay-bill/README.md)). Nothing is ever called a payment event.

Business › Activity › Visits shows the two on one page (MESITA-8036; two pages since MESITA-7750): the bills, one row a bill, then [Stamps and rewards](business-page.md#what-happened-in-activity), one row for each guest who joined, visit counted or reward given. No row carries both yet. The visit ticket of Pay Bill and its status words do not change.

## What the owner reads

Four numbers on Business › Rewards, all time: **Members** (guests holding the card now), **Visits** (scans that counted), **Cards filled**, **Rewards given** (full cards marked Given).

## The card

The place's photo, N of M circles filled, the place's name, one QR and "Powered by Mesita" under it. Premier removes that line. The card's code names one guest at one place and never expires by itself, because a wallet pass cannot change its code.

**One QR** (Pato, 2026-12-26, MESITA-8039; it was two codes and two scans since 2026-12-22). A paid bill is also today's visit on the card: the guest shows the Pay Bill QR ([Pay bill](../pay-bill/README.md)) and the card follows by itself, whether the bill was paid with credits, by card or in cash. It runs after the payment's answer, from every path that turns a bill paid (`_shared/rewards/bill-visit.ts`), and never fails or changes a payment. The card's rules do not move: one visit a day, so a bill and a card scan on the same day are one visit, and nothing on a full card. A guest with no card gets it by paying, when the profile holds what [joining](doors.md) needs; a guest who left stays left; the test guest holds no card; where Rewards is off nothing is written. The card's own QR still works, for a visit with no bill and for Given. A card scan never starts a payment.

## Words

The product is **Rewards**, the thing a guest holds is the **card**, a counted scan is a **visit**, and the staff's tap on a full card is **Given**. A voucher's or a bid's extra credit is still a bonus, never a reward ([Banned words](../vocabulary/banned.md)).

One act has three names, by who says it: the staff tap **Given**, the door is `service-reward-redeem`, and the event is `redeemed`.

## Work on it

The whole card runs without a database, from `supabase/supabase/functions`:

```
deno test --allow-all _shared/rewards/
```

It walks every card under every switch, the order of the staff's checks, a forged and an ended code, and what the owner may save, and ends in `ok`. The rules in SQL are `supabase/supabase/tests/database/rewards_model.test.sql`, which only CI runs. A real scan needs `REWARD_CARD_SECRET` in the cloud and a place on the test list.

## Topics

- [The model](model.md)
- [The doors](doors.md)
- [The card's picture](pictures.md)
- [The guest's page](guest-page.md)
- [Credits and Pay Bill on the web](pay-page.md), built and switched off
- [The staff's scan](staff-scan.md)
- [The card in a wallet](wallet-passes.md), built and waiting on Apple's and Google's accounts
- [The owner's side](business-page.md)
- [Reading the trial](trial.md)
- [The Story stamp](story-stamp.md): a visit with a Story counts two stamps; the rule is in the database, the checking is not built

Mesita shows a guest's stamps under their credits on the place's loyalty card, with no QR; Mesita Mini shows the whole visits card, QR included ([The guest's page](guest-page.md#on-the-phones-loyalty-card)). What is still only a plan, one scan for the visit and the bill and a price to remove the Mesita line, is in [Loyalty cards](../future/loyalty-cards.md).
