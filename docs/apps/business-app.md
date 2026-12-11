# B2. The Business app

`apps/web-business` at business.mesita.ai, the place's own console, on real data. Optional for a place; the guest product is the phone app. This page is the frame; the pages have their own:

- [B2.1 The team and the claim](business-app-team-and-claim.md)
- [B2.2 Monitor](business-app-monitor.md)
- [B2.3 Profile](business-app-profile.md)
- [B2.4 Payments](business-app-payments.md)
- [B2.5 Premier, General and Admin](business-app-premier-general-admin.md)
- [B2.6 Bids](business-app-bids.md), behind the `bids` flag
- [Business onboarding](business-app-onboarding.md), the owner's path from sign-in to a first sale

**The phone twin.** The phone app has a Business side, a functional twin of this console: [A2 §13](mobile-app-business-side.md). Both stay (Pato, 2026-12-11: "keep both"), and every page of this console points owners to the phone app (below).

## The phone app's bar

Every page, signed in or out, starts with one thin brand-pink bar (`components/shell/AppBar.tsx`, MESITA-6641): a phone icon from `sm`, one line, "Manage your place from your phone with the Mesita app." in the console's language (`appbar.line`, en, es-MX, pt-BR), and a white **Get the app** pill (an English literal, as every button) that opens https://mesita.ai/app in a new tab. That page sends each phone to its store (MESITA-6620), so the bar does not change when the store links land. It is mounted in three places: on the landing above its black header, on the sign-in hop (`/auth/post-signin`), and in the console frame on top of the page column, beside the side menu from lg and above the phone's top bar below lg. It scrolls away with the page; the menu and the phone's top bar stay where they were, and it covers no navigation.

## Sign-in and builds

- **Sign-in** (`/`): Google accounts only, owners and Mesita staff alike. Every `business-*` door refuses any other session (`google_only`) and the app signs it out. The first sign-in creates the owner's `consumers` row, with no phone. A deep link survives sign-in (a short cookie the edge wall sets). Post-signin sends anyone without exactly one place to `/places`.
- **New builds**: an open Business window checks `/api/version` when you come back to it and reloads onto a new build at the next screen change or when the page goes hidden. It never reloads over the editor's unsaved edits, and the hidden reload waits while a field has focus or while a field you typed into still holds text.
- **Account** (`/account`, the menu's foot): the Google email, Sign out and, while the `business_language` flag is on, the Language row (A3). Nothing is billed there: Mesita never charges a place; a place's Premier is bought on its Premier page.

## The menu

The side menu is the only navigation (`components/shell/BusinessShell.tsx`); place pages have no tab row. Top to bottom:

- **Mesita**, the word in Outfit, as the guest app draws it.
- **The place card**, the same as the phone's, one step lighter than the menu (`#2a2a2a`): a 52px photo, the current place's real name on up to two lines and your role in soft white (Owner · Editor · Mesita staff); the head opens `/places`. Under it two pills: **Change** (`/places`) and **Add a place** (`/add`, never greyed). It has no visible label.
- **MONITOR** (a small-caps soft-white label, as MANAGE): Customers · Views · Visits · Vouchers · Gifts · Payouts, and Bids after Vouchers while the `bids` flag is on (B2.2, B2.6).
- **MANAGE**: Profile · Premier · Payments · General, and **Admin** for Mesita staff only (B2.3 to B2.5). Payments is one row whether or not the place is onboarded, with one quiet dot while the place's Stripe account cannot charge ("Connect Stripe") or while Mesita's decision on a credit line request is unread, which wins.
- **At the foot, two 64px tiles** side by side, icon on top and the word below: **Account** (outlined, a white-25% border; `/account`) and the white **Mesita Guest** (MESITA-6663; it read "Mesita app") tile (`#e10069`, "Switch to Mesita" to screen readers), which opens the guest app at https://mesita.ai in the same tab.

The current place is the one in the URL, else the last place you opened this visit, else the first you run. The menu is never empty: with no place at all the switcher reads "Choose a place" and both groups still show, every row greyed and not a link. Hiding a row is never the gate: every place door asks the server (`place-access`) and a stranger gets 404.

The menu is plum `#47071f` (`brand-pink-950`, MESITA-6661; it was wine, hot pink, before that near-black) for everyone, owners, editors and Mesita staff alike, the dark of mesita.ai's Home band: white rows with monochrome Phosphor icons at 20px, the open page a white-20% pill with a solid icon, the dot soft white. The place card is one step lighter (`brand-pink-900`) and the Mesita Guest tile is white with plum words. `.business-rail` in `globals.css` swaps the tokens inside the menu only; the top bar and the pages stay light. The menu is 288px wide at every width, the phone's, so the card's two pills fit their words. Every row is one size, 40px on one inset. Rows carry no browser `title` that repeats their name; `aria-label` names them, and a title stays only where it adds something (a row's dot, a greyed row's "choose a place first", the place card's "switch place"). On a short window the groups scroll and the foot tiles stay pinned.

**On a phone** (below lg, managers work on their feet) a top bar holds the menu button, the open page's name (Places on `/places`, `/add` and `/claim`; Account on `/account`) and the current place's photo, which opens `/places`. The button slides the same side menu in from the left over the page (288px, behind a dim scrim), with the same rows, dots and the same dark menu; a row, the scrim, Esc or any navigation closes it, and the button wears a row's dot. There is no icon strip, so the page has the whole width.

**Every page starts with the same header**: a full-width white band with a bottom line, the page's name and one grey line (`PageHeader`; on a place page `PlaceTabTitle` fills it from `place-tab-meta.ts`, as the menu does). Page actions sit in its top right (`HeaderActions`), and Enriching sits on the band's right; below lg the title and its line stand alone and the buttons wrap in a row under them, each 44 px. Every section box's icon sits on one grey rounded square (`SectionCard`), and the Google, Instagram and Facebook marks keep their colours on it. The app carries its own `public/channels/` logos; links say the brand (Uber Eats, OpenTable).

## Routes

The pages are `/` (sign in), `/auth/post-signin`, `/places`, `/add`, `/account`, `/claim/<id>` (deep link) and `/places/<id>/` customers · views · visits · vouchers · bids · gifts · payouts · money · profile · premier · payments · general · all · admin. Old addresses redirect in one hop (query kept) from one table in `next.config.ts`: `/more`, `/products`, `/settings`, `/payments`, `/prepayments`, `/rewards` and `/claim` → `/places`; `/places/<id>` and …/preview → profile; …/billing → premier; …/future, …/products and …/soon → all; …/rewards, …/discounts and …/stories → payments; …/transactions → money; `/internal` and `/admin` → `/places`; …/internal → admin. Page redirects add …/credits → payments' Credit card, …/onboard → payments, …/reviews → profile, …/reservations and …/settings → General's section. Every link, router call and Stripe return URL builds its path in `src/lib/routes.ts`. Under a place, only a place the server refused reaches the not-found page, and only then does the menu forget the place; Leave place forgets it too (`forgetShellPlace`).

## How the console loads

- Each place page is the place layout (`business-place-get`, read once per place) plus the page's own Edge Function. Clicking between pages of a place re-runs only the page's read, not the layout's.
- Every click inside a place paints a loading skeleton at once.
- The console layout reads the session and the identity together, in parallel, as the admin console's does.
- Each `business-payments-get` and `business-place-get` call writes one `[timing]` line (each stage's ms and the place id) to `function_logs`.
- **Kept warm**: Supabase drops every Edge Function isolate about 200 s after it boots, and a call that finds none waits about 430 ms before the runtime even starts, then runs its handler slower while connections open. The pg_cron job `keep-console-warm` pings the first-load functions of both consoles (the business identity, place, payments and monitor reads; the admin identity, config, credit lines, money issues and call cost reads) every 30 s, 07:00–01:59 Mexico City time. The ping carries `x-mesita-warm: 1`; `serveJson` answers it with a 204 before the handler (no auth, no reads) after one request to the project's auth health check, so the first real read reuses a warm connection. It costs about 615k invocations a month, inside the Pro plan's 2M. To warm another page, add its function to the job; kill switch `select cron.unschedule('keep-console-warm')`. Pages whose functions are not on the list still pay the cold start after idle.

**Shared backend**: the profile save (`_shared/places/place-update-apply.ts`), the overview read (`_shared/places/place-overview.ts`) and the Premier flows (the `_shared/premier/` folder: `premier-purchase.ts`, `subscription-checkout.ts` and their siblings) serve the admin, guest and business doors alike.

Gone, do not rebuild: Billing (Mesita never bills a place), the Soon page, Rewards and Discounts, the Wallet mock, the Table QR, the place code and Stories.
