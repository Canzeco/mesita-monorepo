# Mesita Mini

**State: designed, not built.** One piece of it exists, switched off: [credits and Pay Bill on the web](../rewards/pay-page.md), for one place.

## What it is

Mesita has two apps for guests (Pato, 2026-12-26, MESITA-8031):

- **Mesita**, the whole product: every place in the city, Home, Search, reservations, credits and bids.
- **Mesita Mini**, the same guest product for **one place**: that place's own guests, with no discovery. No Home, no Search, no other place.

Mesita Business is the place's app and is not one of the two ([Two apps: Mesita and Mesita Business](../mobile-app/two-apps.md)).

## Why it comes first

Mesita Mini is the go-to-market. A place promotes it to the guests it already has, inside the place, so Mesita gets guests without paying for them: the place does the marketing. Those guests and those places are what the full app needs on the day it opens, because discovery is worth little with few places and few guests.

This is the places-first order: Mesita wins the place, and the place brings its regulars.

## What it has

- **The place's prepayments.** The guest's credits at that place and paying the bill with them, on the same infrastructure as Mesita: the same account, the same credits, the same doors on the server.
- **No Bids** (Pato, 2026-12-26: "Mesita Mini doesnt enable Bids"). No bid button, bid ticket or bid filter.
- **The screens of both apps, reused.** Mini is built from the components Mesita and Mesita Business already have, before anything new is drawn.

## What exists today

- **The visits card**, [Rewards](../rewards/README.md), live: one place's card on `rewards.mesita.ai`, opened from the place's printed QR.
- **Credits and Pay Bill on that page**, built and switched off (`place_web_pay`, MESITA-8030).
- **The shared screens** of the phone app, in `apps/mobile/shared`.

## What is missing

- Mesita Mini as a thing a guest can open under that name: its screens, its name on the page or in a store, and its link from the place.
- Buying credits inside it. Today's web page spends credits and sells none.
- The move from Mini to Mesita: how a Mini guest is offered the full app once it opens in their city.

## Open questions

- **Web page or store app.** Whether Mini is the one-place web page grown, a third store app, or both.
- **What a place pays.** A price for Mini was said aloud and is not confirmed in writing; Mesita's fee on a payment is 5% everywhere.
- **One Mini or one per place.** Whether each place gets its own name and icon, or every place opens the same Mesita Mini.
- **When the full app opens.** How many places and guests Mini must bring first.
