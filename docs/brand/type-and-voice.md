# Type and voice

Mesita sets every word in Inter, gives the two consoles a serif for titles, writes its own name in Outfit, and uses one size scale everywhere. It writes in English first, keeps product words and statuses in English in every language, and always shows a currency beside an amount. The type lives in `assets/brand/brand.json` `type`; the voice is held by the glossary and `moneyLabel`.

## The families

- **Body: Inter.** Every word of every product. In the guest app, the guest web and the landing it is also the titles, semibold at their own size.
- **Display: Fraunces**, tracking −0.015em, on web-admin only: `h1` to `h3` and `.font-display`. web-business sets its body, titles and `.font-display` in the design system's sans (`--ds-font-sans`: Apple's system font, Inter where there is none; MESITA-7529). web-landing, web-service and the phone load no display face; web-landing maps `.font-display` to Inter.
- **The written word "Mesita": Outfit 700**, tracking −0.03em (`--font-wordmark`, `--type-tracking-wordmark`), given to web-admin, web-landing, web-business and the phone. It writes the name in the phone's Home header and side menu, both consoles' menus, the sign-in covers and the share card. Mesita Business's sign-in page also sets its headlines in it. web-landing loads Outfit with `preload: false`, but nothing there draws it: the guest web's menus (the top bar from `lg`, the phone header below it) set "Mesita" in the body family, extrabold, beside the white mark.

Each web app's root `src/app/layout.tsx` loads its families with `next/font/google` and puts each one's custom property on `<html>`: `--font-body`, `--font-display` and `--font-wordmark` where given.

## The scale and the weights

One scale, in `type.scale`: Tailwind's `text-xs` to `text-5xl` unchanged, plus four `type-*` roles below `xs`, each a size and a line height:

| Role | Size | Use |
| --- | --- | --- |
| `type-meta` | 10px | Dense meta; the floor, nothing is smaller |
| `type-label` | 11px | Group labels, dense chips |
| `type-eyebrow` | 12px | The uppercase line above a title |
| `type-body` | 13px | Help text and field labels on a dense screen |

Each web app defines the roles in `src/lib/type-roles.ts` and as utilities in `globals.css`. A size off the scale is not a brand size.

**Weights:** normal 400, semibold 600 and bold 700 everywhere. Medium 500 on the consoles and the landing only; the guest app and the phone step from normal straight to semibold. Extrabold 800 for one headline, Mesita Business's sign-in page.

## What the script holds

`deno task sync-brand` writes the type as `--type-size-*`, `--type-line-*` and `--type-weight-*` in each web app's BRAND-TOKENS block, as `BRAND_TYPE`, `BRAND_TYPE_SCALE` and `BRAND_TYPE_WEIGHTS` in `brand-data.ts`, and as `BRAND_TYPE` for the phone. It refuses:

- a root `layout.tsx` that does not load a family given to its app, or does not set that family's custom property;
- any file under an app's `src/` that imports from `next/font/google` a family not given to it (single or double quotes);
- a `type-roles.ts` size that is not on the scale.

It does not check which family a screen sets its words in.

## Voice (§B Voice)

How Mesita writes, in every screen, notification, email and export. Code comments cite this section as "Design §B Voice".

- **English is the base.** Every string is written in English first. Spanish (es-MX), the one other language, is made from the English catalog and the glossary, and a person reviews it. How catalogs work is [Languages](../languages/README.md).
- **Spanglish by design.** Navigation, buttons, product names and every ticket status stay English in every language; only explanations and longer text are translated. The words that never change are `assets/i18n/glossary.json` `terms` plus every status label of the ticket catalog, and `deno task check-glossary` holds every catalog to them. A Business page's load-failure line names the page in English in every language (`failureLines`).
- **Every amount carries its currency:** MX$1,000 or US$1,000, never a bare $1,000. The currency comes first and a whole amount has no cents. `moneyLabel` (`packages/place-profile/src/lib/money.ts`) writes it in the UI, notifications, logs and exports.
- **Mesita is a Beta.** The word is Beta, never alpha, never BETA, shown once per screen by the tag beside the wordmark ([the Beta tag](beta-tag.md)).
- **Product nouns have one spelling,** capitals included: Credits, Voucher, Buy Credits, Pay Bill, Partner account (Mesita Business, the guest apps, emails and legal texts still say Merchant account, until their own issue), Ticket, Premier (one plan; Premier Pro and Premier Max are retired names), Referrals (the user-facing name; code keeps `partner`). The owner's product is Mesita Business. A word not in [Vocabulary](../vocabulary/README.md) is not a Mesita word.
