# apps/web-rewards — the visits card (rewards.mesita.ai)

> Root [`CLAUDE.md`](../../CLAUDE.md) first.

- `/<place id>` is open signed out. `docs/rewards/guest-page.md` is the page; `/pay` is `docs/rewards/pay-page.md`, behind the flag `place_web_pay`.
- **The session lives on the server:** HttpOnly cookies. No browser client holds one; `code-client.ts` keeps nothing.
- **Edge Functions:** `consumer-*` only, from the server.
- One place, never others. No Instagram.
