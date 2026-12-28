# Mesita Mini

**State: being built.** The server side is live: [a guest's own places](../functions/my-places.md). The phone app is written, in `apps/mobile/mini`, and waits on its store records ([how it is built](../mobile-app/mesita-mini.md)). The web side is MESITA-8064; [credits and Pay Bill on the web](../rewards/pay-page.md) exist, switched off.

## What it is

Mesita has two apps for guests (Pato, 2026-12-26, MESITA-8031):

- **Mesita**, the whole product: every place in the city, Home, Search, reservations, credits and bids.
- **Mesita Mini**, the same guest product with **no discovery**: a wallet of the cards of the guest's own places. A place enters it only when the guest scans its QR, opens its link or receives a gift there. Mini never shows a place the guest did not add, and never advertises Mesita: its one mention is "Powered by Mesita".

It is one store app for every place, not one per place. A guest has one account and the same credits in both apps.

Mesita Business is the place's app and is not one of the two ([The phone apps](../mobile-app/two-apps.md)).

## Why it comes first

Mesita Mini is the go-to-market. A place promotes it to the guests it already has, inside the place, so Mesita gets guests without paying for them: the place does the marketing. Those guests and those places are what the full app needs on the day it opens, because discovery is worth little with few places and few guests.

This is the places-first order: Mesita wins the place, and the place brings its regulars.

## What it has

Everything a guest does at a place, on the same infrastructure as Mesita: the same account, the same credits, the same doors on the server.

- **Prepayments.** Buying the place's credits ahead, holding them, and paying the bill with them.
- **Reservations**, at those places.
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

- **The phone app**, `apps/mobile/mini` (MESITA-8063): four pages on a dark bottom bar, Wallet · Buy · Pay · Me (MESITA-8094), a place's card pushed from the Wallet (MESITA-8095), with Scan, Add this card, the visits card, and Mesita's own QR, Buy page, gifts, reservations and tickets.
- **The own places and their three doors**, live on the server, with a separate update gate, push rule (`mini_push`, off) and return from Stripe for the Mini app (MESITA-8062).
- **The visits card**, [Rewards](../rewards/README.md), live: one place's card on `rewards.mesita.ai`, opened from the place's printed QR. The same QR adds the place to Mini.
- **Credits and Pay Bill on that page**, built and switched off (`place_web_pay`, MESITA-8030).
- **One row on mesita.ai › For Consumers** (MESITA-8066): "Mesita Mini", marked Not available yet, with what it is and that a place is added by scanning its QR. It links nowhere ([the page](../guest-web/app-and-business.md)).

## What is missing

- The phone app's Expo project, store records and keys ([the list](../mobile-app/two-apps.md#still-to-do-outside-the-repo)).
- Turning the web page on for a pilot place at a time, and what it needs for that (MESITA-8064).

## Open question

- **When the full app opens.** How many places and guests Mini must bring first.
