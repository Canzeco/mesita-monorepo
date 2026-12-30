# Mesita Go: Add a Place

**State: approved, not built.** Fourth door. Read [Mesita Go](mesita-go.md) first. How a place is added today is in [Paid add](../creation/paid-add.md).

Someone finds a place on mesita.ai or in an app, and `/add` opens with that Google place chosen. Search stays where it is.

## The screens

1. **The place and the price,** and one button to pay. "Buying as" and the name with a pass; otherwise "You are not signed in. You can still buy." No email is asked.
2. **Stripe's page.**
3. **The wait.** "Payment received" first, then the named steps, "Usually about 3 minutes. You can close this page.", Copy link and Share. After 5 minutes it says it is taking longer and that nothing else is needed.
4. **Ready,** with the place's page. Failed and refunded have their own screens.

**The wait has an address of its own,** which opens again from any browser until the place is ready. It is kept in Go's cookie and shown with Copy link before paying. Whether Stripe's receipt can carry it is checked in test mode first.

## Rules

A place already on Mesita opens free. The server sets the price. One open purchase per place. The refunds stay as they are.

## The server

`consumer-place-create-anonymous-start` and `-get`. The screens come from `CreateDialog.tsx`, `add/PlaceWait.tsx` and `add/build-wait.ts` in `apps/web-landing`. BotID runs before the start.

Later the purchase screens leave Mesita Business, Mesita, app.mesita.ai and mesita.ai.

## Checks

The wait opens again from another browser. A closed door starts nothing. A place already on Mesita is never charged.
