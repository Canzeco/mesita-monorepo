# apps/web-rewards — the visits card (rewards.mesita.ai)

> Root [`CLAUDE.md`](../../CLAUDE.md) first.

- `/<place id>` is open signed out. `docs/rewards/guest-page.md` is the page.
- **The session lives on the server:** HttpOnly cookies. No browser client holds one; `code-client.ts` keeps nothing.
- **Edge Functions:** `consumer-*` only, from the server.
- One place, never others. No Instagram.
