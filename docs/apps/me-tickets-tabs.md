# Me › Tickets is Vouchers · Visits · Stories · Gifts (MESITA-4738, 2026-11-23) — history: Stories left Tickets with MESITA-4766

> **History (checked 2026-12-09, MESITA-6511).** Nothing below is live. Me › Tickets is Visits · Vouchers · Bids · Gifts on the phone (Bids with the `bids` flag on, MESITA-6543) (Docs › Tickets); the Story ticket is cancelled, and `consumer-web-list-stories` and the `/me/tickets/stories` route belonged to the deleted web guest app (MESITA-6289).

**This wins over every older line on this page about Tickets' tabs and the /me/tickets/stories redirect.** Pato: "Vouchers Visits Stories Gifts".

- **Four tabs** were on Me › Tickets and on a Loyalty Card's tickets box (there filtered to that place). Stories sits third, with the Instagram mark; it gets the pending dot like the others.
- **Rows:** each of the guest's Instagram Stories, newest first, up to 50 (no Load more). Title "Instagram Story", the place's name and photo. Status words match Business › Monitor › Stories: checking or verified = **Pending** (amber), rejected = **Rejected** (grey, dimmed), rewarded = **Credited** (green, `+$X`). Rows open nothing; there is no Story detail page.
- **Empty:** "No stories yet" with **Find a place** (Search), like Vouchers.
- **Data (retired with Stories):** `consumer-web-list-stories` (JWT, no body): `story_mentions` for the caller in the server's money mode, plus the `wallet_entries` kind `story` credit; returns `{ stories: [{ id, place, state, credit_cents, currency, posted_at, decided_at, simulated }], truncated }` and never the AI verdict, Instagram ids or media link. Stories matched only by Instagram handle (not yet tied to the guest) do not show.
- **Routes:** `/me/tickets/stories` was a real tab again (the MESITA-4641 redirect to Vouchers is gone; a browser that cached that 308 still lands on Vouchers). `/me/tickets/stories/<id>` forwards to the Stories tab.
