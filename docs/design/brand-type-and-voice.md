# B3. Type and voice

## Type

**One decision**, in `assets/brand/brand.json` `type`, recorded as the screens rendered on 2026-12-04.

- **Body = Inter**, every word of every product.
- **Display = Fraunces** (`h1`–`h3`, `.font-display`; tracking −0.015em), on the two consoles only (web-admin, web-business). **web-landing and the phone are Inter only:** no Fraunces; the landing's sections still write `.font-display`, which its `globals.css` maps to Inter; titles are Inter semibold at their own size.
- **The written word "Mesita" = Outfit 700**, tracking −0.03em, in the apps of `type.wordmark.apps` (web-admin, web-landing, web-business and the phone): the guest app's header, the guest web's menu and header on mesita.ai, both consoles' rails, the sign-in covers, the share card; the Business sign-in page also sets its headlines in it. The landing's own sections draw the logo; its root layout loads Outfit (`preload: false`) for the guest web's word. The drawn wordmark's outlines were traced from Red Hat Display ExtraBold, which no product loads.

Each web app's root `layout.tsx` loads its families with `next/font/google` and puts each one's custom property on `<html>`: `--font-body`, `--font-display` and, where given, `--font-wordmark`. The Business rail reads `--font-wordmark`; moving every component that writes the word onto it is the design pass.

**The scale** lives there too: Tailwind's `text-xs` to `text-5xl` plus the four `type-*` roles (meta 10px, label 11px, eyebrow 12px, body 13px), each a size and a line height. **The weights:** normal 400, semibold 600 and bold 700 everywhere; medium 500 on the consoles and the landing only; extrabold 800 for one headline of the Business sign-in page.

**What `deno task sync-brand` writes and holds.** It writes them as `--type-size-*`, `--type-line-*` and `--type-weight-*` in each web app's BRAND-TOKENS block, as `BRAND_TYPE`, `BRAND_TYPE_SCALE` and `BRAND_TYPE_WEIGHTS` in `brand-data.ts`, and as `BRAND_TYPE` for the phone's `theme.ts`. Before writing, it holds `brand.json` to `brand.schema.json`, which requires every key it reads, so a missing key stops the run by its path. It refuses a root `layout.tsx` that does not load a family given to its app or does not set that family's custom property, any file under an app's `src/` that imports from `next/font/google` a family not given to it (single or double quotes), and a `type-roles.ts` size that is not the scale's. It does not check which family a screen sets its words in: moving a screen onto the `--type-*` tokens, or changing a font, is the design pass.

## Voice — how Mesita writes

The rules an agent copies into every screen, notification, email and export.

- **English is the base:** every string is written in English first; Spanish and Brazilian Portuguese are made from the English catalog and the glossary, and a person reviews them.
- **Spanglish by design:** navigation, buttons, product names and every ticket status stay in English in every language, and only explanations and longer text are translated. The words that never change are `assets/i18n/glossary.json` `terms` plus every status label of the ticket catalog, and `deno task check-glossary` holds every catalog to them.
- **Every amount carries its currency:** MX\$1,000 or US\$1,000, never a bare \$1,000 — the currency first, a whole amount without cents, written by `moneyLabel` (`packages/place-profile/src/lib/money.ts`) in the UI, notifications, logs and exports.
- **Mesita is a Beta:** the word is Beta, never alpha, never BETA, said once per screen by the tag beside the wordmark ([the Beta tag](brand-beta-tag.md)).
- **The product nouns are spelled one way**, capitals included: Credits · Voucher · Buy Credits · Pay Bill · Credit Account · Credit line · Ticket · Premier (Premier Pro, Premier Max) · Referrals (the user-facing name; code keeps `partner`); the owner's product is Mesita Business. A word that is not in [Vocabulary](../vocabulary/README.md) is not a Mesita word.
