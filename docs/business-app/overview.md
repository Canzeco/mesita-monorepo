# The console

business.mesita.ai is a Next.js app, `apps/web-business`, that frames every page the same way: a thin pink banner pointing to the phone app, a dark side menu that is the only navigation, and a wine header band on each page. This file explains that frame, how the console picks the place you are working on, how its pages load, and its routes. Each page's own content has its own file in this folder.

## Two faces, one product

The phone app has a Business side that is a functional twin of this console: the same pages, boxes, words, states and Edge Functions, drawn in the phone's own design ([Mobile app](../mobile-app/README.md)). Places use the website; the app is its twin again (MESITA-7577). Every page points to it with **the phone app's banner** (`components/shell/AppBar.tsx`, MESITA-7642): a Mesita-pink strip, a phone icon, ink words, signed in or out. It reads "Mesita Business for iPhone and Android.", never "coming soon", and has no close mark (MESITA-7678). With the store addresses set (`lib/business-app-stores.ts`: `NEXT_PUBLIC_BUSINESS_APP_STORE_URL`, `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL`, https on the store's host) an ink App Store and Google Play button follow; with none, the strip shows its line and no button: no store has the app yet, and the bar never links to mesita.ai, the guest web, whose Business page only leads back here (Pato, MESITA-8074; an ink **Get the app** to `/business-portal` before). Phones show it; it never covers the menu.

## The menu

The side menu (`components/shell/BusinessShell.tsx`, whose `menu()` lists the rows; it draws them with `Selectors.tsx` and `RailRow.tsx`; the phone's top bar is `PhoneTop.tsx`) is the only navigation between pages; a page's sub-pages are one bar inside its header ([The page header](page-header.md)). From the top:

- **Mesita**, the word as the guest app draws it, with no Beta tag.
- **One box, the place,** names the open place by its photo and its name. It opens the Places page (`/places`, [Places](finding-and-adding-a-place.md#places)). It drops no list, and wears a dot while someone offers you a place (`offered` from `business-identity-get`). With no place it reads **Add your first place**, over "Its pages show here once you add it."; **Choose a place** where you run places elsewhere.
- **The rows**, one flat list with no titles and no indent. One set of sizes (MESITA-7671): rows and boxes are 48px tall with 17px words and 12px side padding, a 22px icon or 28px mark on one 24px column, and on the right edge a 16px chevron or a 20px pill; the open row is a dark pink capsule, word and icon bold:
  - **Activity**, one row for the place's records (MESITA-7147). It opens one page whose sub-pages are the bar inside its header: Customers · Views · Reservations · Prepayments · Bills · Gifts · Payouts, with **Injections** (flag `special_vouchers`) after Prepayments; the bids are inside Prepayments and the card's stamps inside Bills (MESITA-8036, MESITA-8087) ([Activity](monitor.md)). The row lights on every one of them.
  - **Profile** · **Payments** · **Premier** · **Settings**, and **Admin** for Mesita super-admins only. Settings is two pills, **Team** and, for the owner, **Place** ([page notes](page-notes-place-and-account.md)).
  - **A place opens on Activity › Customers**: after sign-in, from Account and from the Places search (`placeHomeHref` in `lib/routes.ts`). While a bid is live the Activity row wears the count and opens on **Prepayments**, where the live bids wait for **Not now** or **Accept** ([Bids on the Business side](../bids/business-app.md); MESITA-7738).
  - **Activity** is open to every place, its row never padlocked (MESITA-7635); it opens on Customers, and its money pages open the lock panel ([below](#the-console-grows-with-the-place)). Card payments (`/activity/money`) has no tab; links reach it.
  - **Payments** wears a pink **Activate** pill, white letters, while the payments onboarding is unfinished (the place has never held live Prepaid capacity; MESITA-6729). Otherwise it carries one quiet dot while the place's Stripe account cannot charge ("Connect Stripe"), or while Mesita's decision on a capacity request is unread; the decision wins over both.
- **Account** (`/account`) is a box at the foot, one row: your photo (initials until you set one), your name, a chevron. It is the place's box, one component (MESITA-7671). Language, notifications, sign out and **Open Mesita** (https://mesita.ai) are on that page.

## The console grows with the place

No single giant onboarding (MESITA-6729). Two states stay apart. **Owner** is the verified claim and never changes, even if Stripe disconnects later. **Payments turned on** means the place finished the three steps on Payments once: the Merchant agreement, Stripe, and Prepaid capacity (requested, then approved by Mesita) (`placeOnboarded` in `lib/onboarding.ts`, from `onboarding.ever_approved_line`; an unread answer counts as on). It is one fact: the blue Activate box, the steps view on Payments and the padlocks all read it.

- **Day one:** Activity with Customers, Views and Reservations (Pato, 2026-12-17, MESITA-7223), Profile, Premier and Payments open as soon as the place is claimed. Premier stays open: the owner pays for it, apart from the place's payments.
- **Locked until payments are turned on:** Activity's Bids and money lists: Prepayments, Bids, Injections, Bills, Gifts, Card payments and Payouts (`PAYMENTS_LOCKED_TABS` in `lib/routes.ts`; MESITA-7102, MESITA-7223). Their tabs stay visible and still open, with no mark (MESITA-7228, MESITA-7634). Each of these pages shows only one **Activate Payments first** panel with an **Activate Payments** button to Payments (`components/shell/PaymentsLock.tsx`, which the place layout wraps around every page).
- **One-way:** once on, these pages never lock again. They are the place's record of its guests, what it owes them and what it was paid, so it needs them most when something goes off.
- **Display only:** every money door still asks the server; the lock only decides what the console draws. The phone does the same ([The business side](../mobile-app/business-side.md)).

## When Stripe or the credits go off

The two accounts are independent: either can go off alone, and neither takes the other, the place's ownership or its Activity with it.

| | Stripe stops charging | The credits go off (Mesita ended every line) |
|---|---|---|
| New vouchers and bids | Stop | Stop |
| Bill, with credits and outside Mesita | Keeps working | Keeps working |
| Credits guests already hold | Still spend: they are the place's debt | Still spend, for the same reason |
| Payouts to the bank | Stripe decides | Keep going |
| Activity | Stays open | Stays open |
| What Payments shows | "Connect Stripe" dot on the row, the fix on Account | "No Prepaid capacity" above the switches, the Merchant account on Account |

A new version of the Merchant account terms is neither: offers already on stay on, and the Merchant account row offers the new one to sign ([Sign the Merchant account](../credit-lines/sign-the-commerce-account.md)).

The menu is the design system's ink, its two boxes one step lighter, with white words and monochrome Phosphor icons. The colours are swapped inside the menu only (`.business-rail` in `globals.css`); the pages stay light. The menu is 280 px wide. On a short window the rows scroll; the two boxes stay pinned. Each page's name and icon come from one table, `components/shell/place-tab-meta.ts`, which the menu and the page header both read. Prepaid wears the percent of the guest apps' Buy Credits, and Business a briefcase (Pato, 2026-12-28, MESITA-8100).

**Which place is current.** The one in the URL, else the last place you opened this visit, else the first place you run. With no place at all, Mesita staff read "Choose a place" over every row, greyed and not a link.

**On a phone** (below the `lg` breakpoint) a top bar holds the menu button, a title (the current place's name on its pages, else Places, Account or Mesita; the page says its own name in its header) and the current place's photo (which opens `/places`). The button slides the same side menu in from the left over the page, behind a dim scrim; a row, the scrim, Esc or any navigation closes it. The button wears a row's dot so its news still shows.

**Every page starts with the same header** (MESITA-6781, Pato's canvas): a wine band (`#940543`) with the page's name in the display serif and one line, both white (`PageHeader`; on a place page `PlaceTabTitle` fills it). Page actions sit at its top right (`HeaderActions`); below `lg` they wrap into a row under the title, each 44 px tall. The shared kits behind these pieces are described in [Design](../design/README.md).

## How the console loads

- **The wall.** Only `/`, `/auth/*` and `/api/version` are public (`src/proxy.ts`). The console layout, `src/app/(console)/layout.tsx`, reads the session and the identity (`business-identity-get`) together on every console page.
- **A place page** is the place layout (`src/app/(console)/places/[id]/layout.tsx`, which reads the place once with `business-place-get`) plus the page's own Edge Function. Moving between pages of one place re-runs only the page's read. Every click inside a place paints a loading skeleton at once.
- **The callers.** Every Edge Function call is a server action in `src/lib/api/`, one file per area: `identity`, `my-places`, `claim`, `team`, `premier`, `verifications` (staff), `payments`, `credit`, `monitor`, `views` and `bids`. Each goes through `efInvoke` (`src/lib/supabase-ef.ts`) and answers the `Result` of `src/lib/api/core.ts`.
- **Only the server refuses.** Every place door checks access on the server (`_shared/business/place-access.ts`); a person who does not run the place and is not staff gets 404. Only a place the server refused reaches the not-found page, and only then does the menu forget the place.
- **New builds.** The bundle carries its build's commit; `components/shell/DeploymentWatcher.tsx` compares it with `/api/version` when the window comes back into focus. On a mismatch it reloads at the next screen change or when the page goes hidden, but never over unsaved edits, and the hidden reload waits while a field has focus or still holds typed text.
- **Kept warm.** A Supabase function that has been idle starts cold and answers slowly. The pg_cron job `keep-console-warm` pings the first-load functions of both consoles every 30 seconds during Mexico City's waking hours. The ping carries `x-mesita-warm: 1`, which `serveJson` answers with a 204 before any auth or read. Kill switch: `select cron.unschedule('keep-console-warm')`. Pages whose functions are not on the list pay the cold start after idle.
- **Shared backend.** The profile save (`_shared/places/place-update-apply.ts`), the overview read (`_shared/places/place-overview.ts`) and the Premier flows (`_shared/premier/`) serve the admin, guest and business doors alike.

## Routes

The pages are `/`, `/auth/post-signin`, `/places`, `/add`, `/account`, `/claim/<id>`, `/join/<id>` (a team invite's link, [Invites](../managers/invites.md)) and, under `/places/<id>/`: profile, rewards/card, rewards/qr, premier, payments, settings/team, settings/place, settings/terminate and admin, and Activity's sub-pages under `/places/<id>/activity/`: customers, views, bookings, rewards, bills, vouchers, past-bids, advances, gifts, payouts and money. Every link, router call and Stripe return URL builds its path in `src/lib/routes.ts`.

Old addresses redirect in one hop, query kept, from the `REDIRECTS` table in `next.config.ts`: `/more`, `/products`, `/settings`, `/payments`, `/prepayments`, `/rewards`, `/claim`, `/internal` and `/admin` go to `/places`; `/places/<id>` and …/preview go to Profile; …/billing to Premier; …/all, …/future, …/products and …/soon to Profile; …/general and …/reservations to Profile's Reservations pill; …/team and …/settings to Settings; …/payments/terminate to settings/terminate (MESITA-7751); …/rewards to rewards/card; …/discounts and …/stories to Payments; …/transactions to Card payments; …/bids to Activity › Bids (MESITA-7738); …/internal to Admin. A few page files redirect themselves: …/inbox to the page a place opens on (Activity › Customers), …/credits to Payments' Credit card, …/onboard to Payments, …/reviews to Profile's reviews.

## Gone

Do not rebuild: Organizations, their page, name, logo and the `/welcome` naming step (MESITA-7554; the idea for later is [Organizations](../future/organizations.md)), General (MESITA-7443: its switches are Profile › Settings, Leave is on Account), the Inbox (its live bids are Activity › Bids, its setup step is Payments, its payouts are Activity › Payouts; MESITA-6781), Billing (Mesita never bills a place for the console), the Soon page, Discounts, the Wallet mock, the Table QR, the place code, Stories, the Onboard page and the cross-place claim requests page.

Every phone field is `PhoneField` (`components/ui/manage.tsx`): a flag picker beside the number, sent as E.164 (MESITA-7567).
