# Mesita Go: gifts

**State: approved, not built.** Third door, after email works. Read [Mesita Go](mesita-go.md) first. How a gift works today is in [Links](../links/README.md).

A friend opens a gift link, sees who sent it, types an email and a code, and the credit is theirs. Pato, 2026-12-30: gifts are claimed by email. **This replaces the earlier line that a gift goes straight to the app.**

## The screens

1. **The gift.** Who sent it, how much, the place, and the claim button.
2. **Who you are.** Email and code, or the phone. Skipped with a pass.
3. **Yours.** The balance, how to pay with it, "Open my credit" (app.mesita.ai) and Mesita Wallet below it.

Each of these has a headline and a next step: already yours, claimed by someone else, taken back, you sent it, over the most one person may hold here (with no names or figures of others), wrong link, too many tries, door closed.

## Rules

- **A look never takes the gift.** Only the button does, so a message app that opens the link to draw its picture changes nothing.
- Pages are not stored, not indexed and send no referrer, with the limits on wrong keys that exist today.
- A gift is taken once, never by its sender, within the most one guest may hold at a place, and never expires.
- An account made here passes the same first step as in the apps, so it opens there without a dead end.

## The server

`consumer-gift-preview-get` (public, narrow) and `consumer-gift-claim` (signed in, or a pass). `mesita.ai/g/<key>` forwards to Go, so links already sent keep working. The redirect, the preview picture, the no-index rule and the phone apps' link files change together, and the preview is checked in WhatsApp. Builds already installed keep their own claim screen and server path.

Later the claim screens leave Mesita, Mesita Wallet, app.mesita.ai and mesita.ai. The apps keep sending a gift, its ticket, sharing it again and Take back.

## Checks

Two claims at once, one wins. A scanner's GET takes nothing. The sender is refused. A pass for another gift is refused.
