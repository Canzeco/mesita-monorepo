# What the guest web is and how it is wired

`apps/web-landing` is one Vercel project (`mesita-web-landing`) that answers `mesita.ai` and `landing.mesita.ai`. It holds the browse-only guest web, the Add and Consumers pages, Mesita Business's pitch page, the pricing and legal pages, and the pages shared links land on. It keeps no session and holds no server secret: it reads through Edge Functions with the publishable key, asks a shared table before every call, and sends anything a visitor cannot do to the phone app. This page covers the switch, the addresses, the calls, and the language rules.

## The switch, `GUEST_WEB`

`GUEST_WEB` is a server-only env value read in one place, `src/lib/guest-web.ts`. `on` shows the guest web; anything else, unset included, hides it. It is `on` in production. The browser never learns it.

- **On.** `src/proxy.ts` sends `/` to Discover at `/discover` (`app/(guest)/discover/page.tsx`) with a 307, and `/search`, `/home` and `/home/*` with a 308, keeping `?q=`.
- **Off.** The `(guest)` layout calls `notFound()`, and the proxy answers every guest root (`g`, `place`, `pay`, `wallet`, `me`, `home`, `search`, `reserve`, `reservation`, `reservations`, `saved`, `sign`, from `GUEST_ROOTS` in `lib/app-return.ts`) with the plain "Open Mesita" page: one line, "This link opens in the Mesita app.", a button to the same path as a `mesita://` link, `no-store` and `no-referrer`. `/` itself is in the proxy's matcher but is no guest root, so with the switch off the proxy answers `/` with a plain-text 404; no page is drawn at `/` in either state.

**Switching it.** Vercel binds env values to a deployment, so a changed `GUEST_WEB` needs a new deployment. `vercel redeploy` alone does not make one: the build runs `vercel.json`'s `ignoreCommand`, finds `apps/web-landing` and `packages/place-profile` unchanged since the last deployed commit, and cancels. Two ways work: deploy the same commit with `vercel deploy --prod` from a tarball of it (`git archive`), so the build has no previous commit to compare; or `vercel rollback` to the deployment built before the change, the fastest way back.

## The addresses

| Address | What it is |
| --- | --- |
| `/discover` | Discover: the map, the search field, the places ([Discover](discover.md)); `/` is a 307 to it, `/search` and `/home/*` 308s |
| `/place/<slug>`, `/place/<slug>/contact`, `/place/<slug>/menu/<n>` | A place and its sub-pages ([A place on the web](place.md)) |
| `/add` | Add a place: find a place and pay to add it ([Add a place](add-a-place.md)); `/create` answers 308 here with its query (MESITA-6890) |
| `/referrals`, `/r/<CODE>` | Old addresses, go on to `/add` ([Gone for good](../operations/gone.md)) |
| `/products` | Products: Mesita App, Guide, Wallet, Business, Capital, and their questions ([the page](app-and-business.md#products)) |
| `/mesita` | About: what Mesita is, Investors, the company's questions ([the page](app-and-business.md#mesita)) |
| `/consumer-app` | Getting the app, the address the QR points at: the phone's store once its address is set, else `/products#wallet`; `/app` and `/consumers` are 308s to it |
| `/investors/thesis` | The Mesita Thesis, two pillars, five products and a conclusion ([For Investors](investors.md)) |
| `/business-portal`, `/investors`, `/investors/questions` | Old pages, 307s to their sections of `/mesita` ([Old addresses](app-and-business.md#old-addresses)) |
| `/g/<token>`, `/guarantor/<key>`, `/pay/…`, `/wallet/…`, `/me/…`, `/reserve`, `/reservation/…`, `/reservations`, `/saved`, `/sign` | Shared links and app-only addresses ([Shared links](links.md)) |
| `/pricing` | [Plans and prices](../pricing/plans-and-prices-page.md) |
| `/terms`, `/privacy` | The legal pages |
| `/app/return` | Stripe's way back into the phone app |
| `/sitemap.xml`, `/robots.txt`, `/.well-known/*`, `/og/*` | For crawlers and phones ([Search engines](seo.md), [Shared links](links.md)) |

Every guest page lives in the route group `src/app/(guest)/`. `/pricing`, `/terms`, `/privacy` and `/app/return` sit outside it, so they answer whatever the switch says. `components/guest/routes.ts` is the one table of guest addresses: which menu item each lights, whether a place being added may show its bar, and where Back lands.

## The calls

- **One caller.** `src/lib/supabase/` builds a client from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` that never keeps, reads or refreshes a session. `src/lib/api/_invoke.ts` `invokeEF` sends every call to the `us-west-2` region.
- **The anonymous gate.** Before each call `invokeEF` asks `@mesita/place-profile/lib/anonymous-gate`, the table the phone reads too, as an anonymous viewer. An **open** call goes out. A **quiet** one is answered on the spot with the gate's stand-in answer (an empty list, for example) or refused, and never leaves the browser. An **action** opens `/consumer-app` (`openApp` in `src/lib/anonymous.ts`), never a sign-in card.
- **What the web calls.** Reads: `consumer-places-list` (Discover's map), `consumer-place-get` (a place), `consumer-catalog-list` (the sitemap), `consumer-activity-list` (a place's Social tab), `consumer-gift-preview-get` (a gift link). Memo: `consumer-memo-ask`, the chat on Discover, which writes only its limits' counters ([Discover](memo.md)). Writes: `consumer-activity-track` with `kind: "viewed"` and `consumer-share-open-track` (the two anonymous counters), `consumer-impressions-record` (the place cards a visitor saw, with no id at all: [Views](../social/the-two-events.md#views-the-card-was-on-the-screen)) and `consumer-premier-ad-record` (a Premier card's view and tap). Add a place's three calls and the place's Upgrade page's two skip the gate ([Add a place](add-a-place.md), [A place](place.md#the-upgrade-page)).
- **Who may be called.** The web may name only the `consumer-*` functions the gate marks open or quiet, plus the five in `WEB_ANONYMOUS_ADD`. The `GUEST-WEB-ANONYMOUS` test in `ef-caller-acl.test.ts` fails on anything else ([Functions](../functions/README.md)).
- **Counters only.** A visitor makes no row of their own. The click counter (`viewed`) carries a random per-tab id (`sessionStorage` `mesita.anonymousId`); the share counter a random per-browser id (`localStorage` `mesita.visitor`). Neither names a person, and no cookie is set.

## Hosting

- **One host.** `src/lib/site.ts` holds `https://mesita.ai`; `metadataBase`, the sitemap, robots.txt, canonicals and structured data use it, never `www`. `landing.mesita.ai` keeps answering, because Stripe returns and older phone builds link it.
- **Builds.** Vercel builds `main` only (region `pdx1`). The `ignoreCommand` and the `web-landing` CI filter also watch `packages/place-profile/**`, since the place screen comes from that package.
- **Headers.** `next.config.ts` sets the security headers on every path, `no-store` and `no-referrer` on `/g/*` and `/guarantor/*`, `no-referrer` on the app-only roots, and `X-Robots-Tag: noindex, nofollow` on `/g/*`, `/guarantor/*` and `/app/return`. The CSP names the Supabase project and the Google origins the map needs ([Operations](../operations/security-headers.md)).

## Language

The web speaks the device's language unless the visitor picks **EN / ES** in the wide top bar (MESITA-7442): that choice is kept a year in the `mesita_lang` cookie, which the server reads too, and wins over the device. A Spanish address (`/es/discover/<city>`, [A page per city](seo.md#a-page-per-city)) reads in Spanish whatever the device or the cookie says, until the visitor picks a language there, which also changes the address. `src/i18n/` holds two catalogs, `en` and `es-MX`. On the server the `(guest)` layout reads the request's `Accept-Language` and passes it to `GuestLanguageProvider`, so the first paint is already translated; in the browser the provider follows `navigator.languages`. How the language is chosen across Mesita is [Languages](../languages/README.md).

- `<html lang>`, the default title and description, and each guest page's `<title>` follow the request (`lib/request-language.ts`, the `guest.title.*` keys); the tab on Discover reads "Discover · Mesita". The root layout reads the request only with the switch on.
- The share card (`openGraph`) stays English, for crawlers. `/terms` and `/privacy` say `lang="en"` on their own wrapper: they have no translation.
- The words the phone keeps English stay English here: Reserve, the card's Open and Closed, the place tabs Overview · Reviews · Social · Menu, "per person", the Call and Website rows, gift status words. The place screen's open state and loading line come from `@mesita/place-profile`'s own catalog.
- `/products` and `/mesita` translate their sentences but keep product, plan and module names English ([Products, About and the legal pages](app-and-business.md)).
