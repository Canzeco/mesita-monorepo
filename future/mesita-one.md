# Mesita One

**State: built, switched off.** The switch is `MESITA_ONE_ON`.

## What it is

Mesita's paid plan for guests: **US$1 a month, cancel anytime.** A free guest can make a few reservations each month. Mesita One raises that limit, so a regular can book as often as they eat out. It is for the guests who use Mesita the most.

## How it would work

### The guest

1. Opens Me › Plan and sees two boxes: **Mesita Free**, with the reservations used this month, and **Mesita One**, with its price and what it adds.
2. Taps Upgrade and pays US$1 on Stripe's page.
3. Is on Mesita One at once. The plan renews each month.
4. Cancels whenever they want. The month already paid runs out, and then they are on Free. Nothing is refunded.

A guest who reaches the free limit on the Reserve page is offered the upgrade there.

### The place

Nothing changes. It gets the same phone call for a table.

## What it adds

| Perk | State |
| --- | --- |
| More reservations a month | The reason to buy it. The number is not set |
| [Mesita Bids](bids.md) | Later. Name an amount, send it to up to 10 places, and the first to accept gives extra credits |
| [The MCP connector](mcp-connector.md) | Later. The guest's own AI assistant finds places, checks credits and books |

An older plan said a bid could go to up to 20 places. The built system sends to 2 to 10, and that is the number to use.

## What exists today

Everything needed to sell it, hidden:

- **The plan on the account.** `consumers.plan` is `free` or `premium`. "Mesita One" is only the name people read; the stored value stays `premium`.
- **The price.** `PRO_PRICE_CENTS` is 100 cents of US dollar, in `_shared/consumers/guest-plan.ts`.
- **Three functions.** `consumer-plan-get` reads the plan from Stripe, `consumer-plan-start` opens the payment, `consumer-plan-cancel` stops the renewal.
- **The screens.** Me › Plan, and the offer inside Reserve.
- **The switch.** `MESITA_ONE_ON` in `apps/mobile/shared/src/features/reservations/reserve-plan.ts`. While it is off, Me shows no Plan, Reserve never offers it, and `/me/plan` only lists the Premier a guest pays for places. The website does not mention it.

The mechanics are in [Plan: Free or Mesita One](../docs/consumers/plan.md).

## What is missing

- **A limit of its own.** Today both plans have the same number of reservation requests a month, 10, set on Admin › System › Limits (`monthlyReservationCap()`). Sold now, Mesita One would give nothing.
- **The two later perks.** Bids is built and off. The connector is an idea.
- **A check of the store rules.** The plan is paid on Stripe's page, outside the app. Apple and Google have rules for a plan sold inside an app ([What the stores let the phone app sell](../docs/mobile-app/store-rules.md)).

## Why it waits

At launch every guest gets the same limit, and few will reach it. A plan that raises a limit nobody reaches has no buyer. US$1 is also a small price, and Stripe's fixed fee takes a large part of it.

## When to bring it back

When Admin shows that guests reach the monthly limit and come back to try again. **Suggestion:** wait until bids or the connector is open too, so the plan has more than one reason.

## Steps to bring it back

1. Choose the Mesita One limit, and make `monthlyReservationCap()` read it for a `premium` guest.
2. Check the store rules for how it may be sold in the app.
3. Decide which later perks are shown with a Soon mark, if any.
4. Set `MESITA_ONE_ON` to true, and ship a new build of the app.
5. Add it to the website and to [Pricing](../docs/pricing/README.md).
6. Buy it once with a real card, renew it, and cancel it.

## Open questions

- How many reservations for Free, and how many for Mesita One? Is there still a ceiling, so nobody books tables for strangers?
- Is it one price everywhere, in US dollars, or a price in pesos for Mexico?
- If bids open before Mesita One, are they free for everyone, or only for the plan? The plan lists them as a perk; the built system lets any guest bid.
- Should it be billed by the year, so the card fee is paid once?

## Where the detail lives

[Plan: Free or Mesita One](../docs/consumers/plan.md) · [The reservation cap](../docs/reservations/reservation-cap.md) · [Bids](bids.md) · [MCP connector](mcp-connector.md).
