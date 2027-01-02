# Mesita One

**State: built, then removed** (Pato, 2027-01-02, MESITA-8236). It was switched off from 2026-12-14 (MESITA-6959) and nobody ever held a subscription. The code is deleted, and git still has it: everything below is in commit `da4b178` and before.

## What it is

Mesita's paid plan for guests: **US$1 a month, cancel anytime.** A free guest can make a few reservations each month. Mesita One raises that limit, so a regular can book as often as they eat out. It is for the guests who use Mesita the most.

## How it worked

### The guest

1. Opened Me › Plan and saw two boxes: **Mesita Free**, with the reservations used this month, and **Mesita One**, with its price and what it adds.
2. Tapped Upgrade and paid US$1 on Stripe's page.
3. Was on Mesita One at once. The plan renewed each month.
4. Cancelled whenever they wanted. The month already paid ran out, and then they were on Free. Nothing was refunded.

A guest who reached the free limit on the Reserve page was offered the upgrade there.

### The place

Nothing changed. It got the same phone call for a table.

## What it adds

| Perk | State |
| --- | --- |
| More reservations a month | The reason to buy it. The number was never set |
| [Bid Credits](../bids/README.md) | Never tied to the plan: no reason to pay |
| [The MCP connector](mcp-connector.md) | An idea. The guest's own AI assistant finds places, checks credits and books |

## Why it went

- **It added nothing.** Both plans had the same 10 reservation requests a month.
- At launch few guests will reach the limit, and a plan that raises a limit nobody reaches has no buyer.
- US$1 is a small price, and Stripe's fixed fee takes a large part of it.
- It was never checked against Apple's and Google's rules for a plan sold inside an app.

## What was removed

- **The screens:** Me › Plan (`settings/screens/plan-screen.tsx`, its two photos in `assets/plan/`, the route `/me/plan`), and the offer inside Reserve (`reserve-one.tsx`, `mesita-one-card.tsx`, `plan.ts`, and the offer and Checkout-return rules of `reserve-plan.ts`), with their texts in both languages and the switch `MESITA_ONE_ON`. An old link to `/me/plan` opens Me.
- **The sale:** the Edge Functions `consumer-plan-start` (Stripe Checkout, or a cancelled renewal turned back on) and `consumer-plan-cancel`, and their work in `_shared/consumers/plan-checkout.ts`.
- **The plan itself:** `_shared/consumers/guest-plan.ts`. It held the price (`PRO_PRICE_CENTS`, 100 cents of US dollar) and read the subscription back from Stripe, since there was no webhook. It never sold twice to one guest.
- **The close:** an account close cancelled the subscription first and refused to close if Stripe failed (`endGuestPlan`), then gave other subscriptions of the same customer their automatic collection back (`_shared/premier/keep-collection.ts`), because Stripe's cancel stops it for every open invoice of the customer.
- **The plan in Admin's guest list,** which no page showed.

## What stays

- **The columns** on `consumers`: `plan` (`free` or `premium`; "Mesita One" was only the name people read), `plan_stripe_subscription`, `plan_livemode`, `plan_paid_until` and `plan_cancel_at_period_end`. Nothing reads or writes them. Every row is `free` with no subscription.
- **`consumer-plan-get`,** which now answers only the month's count and limit. It keeps its name because installed phones call it.
- **The monthly limit,** the same for every guest ([The reservation cap](../reservations/reservation-cap.md)).

## When to bring it back

When Admin shows that guests reach the monthly limit and come back to try again. **Suggestion:** wait until the connector is open too, so the plan has more than one reason.

## Steps to bring it back

1. Choose the Mesita One limit, and how it may be sold in the app. Apple and Google both want a digital subscription on their own billing ([What the stores let the phone app sell](../mobile-app/store-rules.md)), so Stripe's page alone may not pass.
2. Restore the files above from `da4b178`, and the plan fields of `consumer-plan-get`. The columns are still there.
3. Make `monthlyReservationCap()` read the new limit for a guest whose plan is `premium`.
4. Restore the close's cancel **before** the first sale, so a closed guest is never billed.
5. Ship a new build of the app, then add the plan to the website and to [Pricing](../pricing/README.md).
6. Buy it once with a real card, renew it, and cancel it.
7. Move these facts back to `docs/consumers/` and delete this file.

## Open questions

- How many reservations for Free, and how many for Mesita One? Is there still a ceiling, so nobody books tables for strangers?
- Is it one price everywhere, in US dollars, or a price in pesos for Mexico?
- Should it be billed by the year, so the card fee is paid once?

## Where the detail lives

[The reservation cap](../reservations/reservation-cap.md) · [Closing an account](../consumers/closing-an-account.md) · [Bids](../bids/README.md) · [MCP connector](mcp-connector.md).
