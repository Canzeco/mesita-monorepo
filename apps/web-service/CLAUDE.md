# apps/web-service — the staff page (service.mesita.ai)

> Root [`CLAUDE.md`](../../CLAUDE.md) first.

- `/pair/<token>` pairs the phone (key in localStorage). `/pay`, `/bill`: scan signs in (`service-sign-in`), staff key in sessionStorage. `/proof/<token>`: the token is the key.
- From `@mesita/place-profile`: `lib/*` only.
- **Edge Functions:** `service-*` only. Rules and pesos are the server's.
- Light theme, no search index.
