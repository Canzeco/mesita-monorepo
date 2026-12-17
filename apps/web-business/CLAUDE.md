# apps/web-business — the place's own console

> Read root [`CLAUDE.md`](../../CLAUDE.md) first. Package law only; [`docs/business-app/`](../../docs/business-app/README.md) describes every page.

- **Who may open a place is the server's answer.** Every place door is a `business-*` EF that asks `_shared/business/place-access.ts` first (a live `place_members` row, or `super_admins`); a stranger gets 404. Hiding a link is never the gate.
- **Edge Functions:** `business-*` only, through the `Result`-style `src/lib/supabase-ef.ts`.
- **The whole place page lives here** (`components/place-manage/`, moved from web-admin); staff also get Reviews and Internal. Admin only links here.
- **Google accounts only:** every Business door refuses any other session (`google_only`).
- **Premier is advertising:** guests see it with a Premier tag (MESITA-6389); it never verifies a place. Only the owner buys it. Money is computed by the server.
- **Light theme, semantic tokens.** All lists every product, current and future; future ones are copy only.
- **The one Business surface** (Rules §2): the phone app is deprecated. A change here owes it only `deno task sync-shared` when `src/i18n/locales` change.
