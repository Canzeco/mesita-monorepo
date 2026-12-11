# The console

business.mesita.ai is a Next.js app, `apps/web-business`, that frames every page the same way: a thin bar pointing to the phone app, a dark side menu that is the only navigation, and a white header band on each page. This file explains that frame, how the console picks the place you are working on, how its pages load, and its routes. Each page's own content has its own file in this folder.

## Two faces, one product

The phone app has a Business side that is a functional twin of this console: the same pages, boxes, words, states and Edge Functions, drawn in the phone's own design ([Mobile app](../mobile-app/README.md)). Both stay. Every page of the console points owners to the phone app through **the phone app's bar** (`components/shell/AppBar.tsx`): one blue strip (`#2563eb`, MESITA-6691) on top of every page, signed in or out, reading "Manage your place from your phone with the Mesita app." in the console's language, with a white **Get the app** pill that opens https://mesita.ai/app in a new tab (that page sends each phone to its store). The bar is mounted on the landing, on the sign-in hop and in the console frame. It scrolls away with the page and never covers the menu.

## The menu

The side menu (`components/shell/BusinessShell.tsx`) is the only navigation; place pages have no tab row. Top to bottom:

- **Mesita**, the word as the guest app draws it.
- **The place card**: the current place's photo, its name on up to two lines and your role (Owner, Editor or Mesita staff). The card opens `/places`. Under it two pills: **Change** (`/places`) and **Add a place** (`/add`, never greyed).
- **MONITOR**: Customers · Views · Visits · Vouchers · Gifts · Payouts. With the `bids` flag on, **Bids** sits after Vouchers and wears a green "N live" box while guests' bids wait for an answer.
- **MANAGE**: Profile · Premier · Payments · General, and **Admin** for Mesita staff only. Payments carries one quiet dot while the place's Stripe account cannot charge ("Connect Stripe"), or while Mesita's decision on a credit line request is unread; the decision wins.
- **At the foot**, two tiles side by side: **Account** (`/account`) and the white **Mesita Guest** tile, which opens the guest web at https://mesita.ai in the same tab.

The menu is dark grey (`#18181b`, MESITA-6691, Pato: "that wine is repulsive … not black but dark") for everyone, with white rows and monochrome Phosphor icons; the open page is a white-tinted pill. The colours are swapped inside the menu only (`.business-rail` in `globals.css`); the pages stay light. The menu is 288 px wide, every row 40 px tall. On a short window the groups scroll and the foot tiles stay pinned. Each page's name and icon come from one table, `components/shell/place-tab-meta.ts`, which the menu and the page header both read.

**Which place is current.** The one in the URL, else the last place you opened this visit, else the first place you run. The menu is never empty: with no place at all, the card reads "Choose a place" and both groups still show, every row greyed and not a link.

**On a phone** (below the `lg` breakpoint) a top bar holds the menu button, the open page's name and the current place's photo (which opens `/places`). The button slides the same side menu in from the left over the page, behind a dim scrim; a row, the scrim, Esc or any navigation closes it. The button wears a row's dot so its news still shows.

**Every page starts with the same header**: a white band with the page's name and one grey line (`PageHeader`; on a place page `PlaceTabTitle` fills it). Page actions sit at its top right (`HeaderActions`); below `lg` they wrap into a row under the title, each 44 px tall. The shared kits behind these pieces are described in [Design](../design/README.md).

## How the console loads

- **The wall.** Only `/`, `/auth/*` and `/api/version` are public (`src/proxy.ts`). The console layout, `src/app/(console)/layout.tsx`, reads the session and the identity (`business-identity-get`) together on every console page.
- **A place page** is the place layout (`src/app/(console)/places/[id]/layout.tsx`, which reads the place once with `business-place-get`) plus the page's own Edge Function. Moving between pages of one place re-runs only the page's read. Every click inside a place paints a loading skeleton at once.
- **Only the server refuses.** Every place door checks access on the server (`_shared/business/place-access.ts`); a person who does not run the place and is not staff gets 404. Only a place the server refused reaches the not-found page, and only then does the menu forget the place.
- **New builds.** The bundle carries its build's commit; `components/shell/DeploymentWatcher.tsx` compares it with `/api/version` when the window comes back into focus. On a mismatch it reloads at the next screen change or when the page goes hidden, but never over unsaved edits, and the hidden reload waits while a field has focus or still holds typed text.
- **Kept warm.** A Supabase function that has been idle starts cold and answers slowly. The pg_cron job `keep-console-warm` pings the first-load functions of both consoles every 30 seconds during Mexico City's waking hours. The ping carries `x-mesita-warm: 1`, which `serveJson` answers with a 204 before any auth or read. Kill switch: `select cron.unschedule('keep-console-warm')`. Pages whose functions are not on the list pay the cold start after idle.
- **Shared backend.** The profile save (`_shared/places/place-update-apply.ts`), the overview read (`_shared/places/place-overview.ts`) and the Premier flows (`_shared/premier/`) serve the admin, guest and business doors alike.

## Routes

The pages are `/`, `/auth/post-signin`, `/places`, `/add`, `/account`, `/claim/<id>` and, under `/places/<id>/`: customers, views, visits, vouchers, bids, gifts, payouts, money, profile, premier, payments, general, all and admin. Every link, router call and Stripe return URL builds its path in `src/lib/routes.ts`.

Old addresses redirect in one hop, query kept, from the `REDIRECTS` table in `next.config.ts`: `/more`, `/products`, `/settings`, `/payments`, `/prepayments`, `/rewards`, `/claim`, `/internal` and `/admin` go to `/places`; `/places/<id>` and …/preview go to Profile; …/billing to Premier; …/future, …/products and …/soon to All; …/rewards, …/discounts and …/stories to Payments; …/transactions to Card payments; …/internal to Admin. A few page files redirect themselves: …/credits to Payments' Credit card, …/onboard to Payments, …/reviews to Profile's reviews, …/reservations and …/settings to General's sections.

## Gone

Do not rebuild: Billing (Mesita never bills a place for the console), the Soon page, Rewards and Discounts, the Wallet mock, the Table QR, the place code, Stories, the Onboard page and the cross-place claim requests page.
