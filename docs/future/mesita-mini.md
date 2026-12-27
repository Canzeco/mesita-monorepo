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

Everything a guest does at one place, on the same infrastructure as Mesita: the same account, the same credits, the same doors on the server.

- **Prepayments.** Buying the place's credits ahead, holding them, and paying the bill with them.
- **Reservations**, at that place.
- **Rewards.** The visits card and its stamps, with [the stamp for an Instagram Story](../rewards/story-stamp.md): the guest posts the place, and the place is seen by that guest's followers for free.
- **No Bids** (Pato, 2026-12-26: "Mesita Mini doesnt enable Bids"). No bid button, bid ticket or bid filter.
- **The screens of both apps, reused.** Mini is built from the components Mesita and Mesita Business already have, before anything new is drawn.

## The place

A place is set up once, in Mesita Business, and that one place serves both apps: its profile, its Merchant account and Stripe, its Rewards card. Nothing is configured twice.

**Mesita Capital works in both apps.** Mesita buys food and drinks from the place ahead and resells them to guests, in Mini and in Mesita alike ([Special vouchers](special-vouchers.md)).

## What a place pays

- **US$20 to add the place**, once, the same [Add a place](../creation/paid-add.md) as today. It covers both apps.
- **5% of each presale.** Nothing a month.

A card terminal takes about 3% of a sale; Mesita takes 5%. Pato may still revisit the price.

## What exists today

- **The visits card**, [Rewards](../rewards/README.md), live: one place's card on `rewards.mesita.ai`, opened from the place's printed QR.
- **Credits and Pay Bill on that page**, built and switched off (`place_web_pay`, MESITA-8030).
- **The shared screens** of the phone app, in `apps/mobile/shared`.
- **One row on mesita.ai › For Consumers** (MESITA-8066): "Mesita Mini", marked Not available yet, with what it is and that it opens from the QR at a place. It links nowhere ([the page](../guest-web/app-and-business.md)).

## What is missing

- Mesita Mini as a thing a guest can open under that name: its screens, its name on the page or in a store, and its link from the place.
- Buying credits and reserving inside it. Today's web page spends credits and does neither.
- The move from Mini to Mesita: how a Mini guest is offered the full app once it opens in their city.

## Open questions

- **Web page or store app.** Whether Mini is the one-place web page grown, a third store app, or both.
- **One Mini or one per place.** Whether each place gets its own name and icon, or every place opens the same Mesita Mini.
- **When the full app opens.** How many places and guests Mini must bring first.
