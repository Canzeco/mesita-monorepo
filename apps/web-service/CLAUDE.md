# apps/web-service — the staff page (service.mesita.ai)

> Root [`CLAUDE.md`](../../CLAUDE.md) first.

- `/pay`, `/bill`: scanning the guest's QR signs in (`service-sign-in`), staff key in sessionStorage. `/proof/<token>` and `/card/<code>`: the link is the key; a card counts a visit.
- From `@mesita/place-profile`: `lib/*` only.
- **Edge Functions:** `service-*` only. Rules and pesos are the server's.
- Light theme, no search index.
