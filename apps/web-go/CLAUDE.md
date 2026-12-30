# apps/web-go — Mesita Go (go.mesita.ai)

> Root [`CLAUDE.md`](../../CLAUDE.md) first.

- One task per link, one page per door. The specification is `docs/future/mesita-go.md` and the door's own page beside it.
- **A door's switch is the server's** (`lib/doors.ts`). No answer reads as closed.
- **Edge Functions:** `consumer-*` only, from the server. The browser talks to this site alone.
- Words in both catalogs, `src/i18n/locales`.
