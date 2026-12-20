# The console

business.mesita.ai is a Next.js app, `apps/web-business`, that frames every page the same way: a thin bar pointing to the phone app, a dark side menu that is the only navigation, and a wine header band on each page. This file explains that frame, how the console picks the place you are working on, how its pages load, and its routes. Each page's own content has its own file in this folder.

## Two faces, one product

The phone app has a Business side that is a functional twin of this console: the same pages, boxes, words, states and Edge Functions, drawn in the phone's own design ([Mobile app](../mobile-app/README.md)). The website is the one places use; the app is [a mirror of the website, deprecated](../mobile-app/business-app-later.md). If it came back, every page would point owners to it through **the phone app's bar** (`components/shell/AppBar.tsx`, hidden while `BUSINESS_APP_OPEN` is false): one blue strip (`#2563eb`, MESITA-6691) on top, signed in or out, reading "Manage your place from your phone with the Mesita Business app." in the console's language, with a white **Get the app** pill that opens https://mesita.ai/business-portal in a new tab. In the console it stays at the top while the page scrolls (MESITA-6722) and never covers the menu.

## The menu

The side menu (`components/shell/BusinessShell.tsx`, whose `menu()` lists the rows; it draws them with `PlaceSwitcher.tsx` and `RailRow.tsx`; the phone's top bar is `PhoneTop.tsx`) is the only navigation between pages; Profile and Activity each add a row of pills under their header for their own sub-pages, and Activity the period picker at the end of its row. Top to bottom:

- **Mesita**, the word as the guest app draws it, with no Beta tag (MESITA-7465).
- **The switcher** (MESITA-7465: a plain row, no card): the current place's round photo, its name, its organization's name under it (your role when it has none and you are not the owner) and a caret. It opens a list of every place you run, grouped by organization, each heading saying **Yours** or your role; then **Add a place**, **Places** for Mesita staff, and **Organization** (MESITA-7466), the open place's ([Organizations](../managers/organizations.md)); it reads **Offer** while someone offers you a place (the switcher then wears a blue dot). With no place it is one link, **Add your first place**, over "Its pages show here once you add it."
- **The rows**, one flat list with no titles and no indent (MESITA-7177, MESITA-7453). Each is 48px tall with a 24px icon and 16px words (MESITA-7465):
  - **Bids** (the live ones) while the `bids` flag is on.
  - **Activity**, one row for the place's records (MESITA-7147). It opens one page whose sub-pages are pills under the header, as Profile's are: Customers · Views & Clicks · Likes · Reservations · Visits · Vouchers · Gifts · Payouts, with **Bids** (the past ones) after Vouchers while the `bids` flag is on ([Activity](monitor.md)). The row lights on every one of them.
  - **Profile** · **Premier** · **Commerce**, and **Admin** for Mesita super-admins only.
<<<<<<< HEAD
  - **Bids** (`/places/<id>/bids`, with the `bids` flag) is where a place opens: after sign-in, from Account and from the Places search (`placeHomeHref` in `lib/routes.ts`; Customers while the flag is off). It holds the **live bids** only, one wide row each with the time left, what the guest pays, the falling bonus, what the place receives and what it owes in food, and **Accept**; then How it works, in four steps. The row wears a wine count while bids wait. Past bids are on Activity.
  - **Activity** is open to every place; before payments are turned on Customers, Views, Likes and Reservations work and its money pages wear a padlock ([below](#the-console-grows-with-the-place)). Card payments (`/activity/money`) has no pill; links reach it.
  - **Commerce** wears a white **Activate** pill while the payments onboarding is unfinished (the place has never held a live balance limit; MESITA-6729), so the next step is always obvious. Otherwise it carries one quiet dot while the place's Stripe account cannot charge ("Connect Stripe"), or while Mesita's decision on a balance limit request is unread; the decision wins over both.
=======
  - **Bids** (`/places/<id>/bids`, with the `bids` flag) is where a place opens: after sign-in, from Account and from the Places search (`placeHomeHref` in `lib/routes.ts`; Customers while the flag is off). It holds the **live bids** only, one wide row each with the time left, what the guest pays, the falling bonus, what the place receives and what it owes, and **Accept**; then How it works, in four steps. The row wears a wine count while bids wait. Past bids are on Activity.
  - **Activity** is open to every place; before payments are turned on Customers, Views & Clicks, Likes and Reservations work and its money pages wear a padlock ([below](#the-console-grows-with-the-place)). Card payments (`/activity/money`) has no pill; links reach it.
  - **Commerce** says **Activate** in light blue, no box, while the payments onboarding is unfinished (the place has never held a live balance limit; MESITA-6729), so the next step is always obvious. Otherwise it carries one quiet dot while the place's Stripe account cannot charge ("Connect Stripe"), or while Mesita's decision on a balance limit request is unread; the decision wins over both.
>>>>>>> origin/main
- **At the foot**, one row, **Account** (`/account`), by the account's initials, never its photo (Pato, 2026-12-19, MESITA-7466: "i fucking hate more button"; More and its menu lasted one PR). Sign out, Language, your organizations and **Open Mesita** (https://mesita.ai, same tab) are on that page.

## The console grows with the place

No single giant onboarding (MESITA-6729). Two states stay apart. **Owner** is the verified claim and never changes, even if Stripe disconnects later. **Payments turned on** means the place finished the four steps on Commerce once: the terms, Stripe, the balance limit request and Mesita's approval (`placeOnboarded` in `lib/onboarding.ts`, from `onboarding.ever_approved_line`; an unread answer counts as on). It is one fact: the blue Activate box, the steps view on Commerce and the padlocks all read it.

- **Day one:** Activity with Customers, Views & Clicks, Likes and Reservations (Pato, 2026-12-17, MESITA-7223), Profile, Premier and Commerce open as soon as the place is claimed. Premier stays open: the owner pays for it, apart from the place's payments.
- **Locked until payments are turned on:** live Bids and Activity's money lists: Visits, Vouchers, past Bids, Gifts, Card payments and Payouts (`PAYMENTS_LOCKED_TABS` in `lib/routes.ts`; MESITA-7102, MESITA-7223). Their pills, and the live Bids row with its flag, stay visible with a padlock and still open (Pato, 2026-12-17, MESITA-7228). Each of these pages shows only one **Activate Commerce first** panel with an **Activate Commerce** button to Commerce (`components/shell/PaymentsLock.tsx`, which the place layout wraps around every page).
- **One-way:** once on, these pages never lock again. They are the place's record of its guests, what it owes them and what it was paid, so it needs them most when something goes off.
- **Display only:** every money door still asks the server; the lock only decides what the console draws. The phone does the same ([The business side](../mobile-app/business-side.md)).

## When Stripe or the credits go off

The two accounts are independent: either can go off alone, and neither takes the other, the place's ownership or its Activity with it.

| | Stripe stops charging | The credits go off (Mesita ended every line) |
|---|---|---|
| New vouchers and bids | Stop | Stop |
| Bill by card | Stops | Keeps working |
| Bill with cash | Keeps working | Keeps working |
| Credits guests already hold | Still spend: they are the place's debt | Still spend, for the same reason |
| Payouts to the bank | Stripe decides | Keep going |
| Activity | Stays open | Stays open |
| What Commerce shows | "Connect Stripe" dot on the row, the fix on Account | "No balance limit" above the switches, the Commerce account on Account |

A new version of the Commerce account terms is neither: offers already on stay on, and the Commerce account row offers the new one to sign ([Sign the Commerce account](../credit-lines/sign-the-commerce-account.md)).

The menu is near-black (`#0f0f0f`, MESITA-7465, Pato: "more Instagram-ish than enterprise") for everyone, with white rows and monochrome Phosphor icons, a fire for Bids; the open page is a `#262626` pill in bold. The colours are swapped inside the menu only (`.business-rail` in `globals.css`); the pages stay light. The menu is 312 px wide. On a short window the rows scroll; the switcher and Account stay pinned. Each page's name and icon come from one table, `components/shell/place-tab-meta.ts`, which the menu and the page header both read.

**Which place is current.** The one in the URL, else the last place you opened this visit, else the first place you run. With no place at all, Mesita staff read "Choose a place" over every row, greyed and not a link.

**On a phone** (below the `lg` breakpoint) a top bar holds the menu button, a title (the current place's name on its pages, else Places, Account or Mesita; the page says its own name in its header) and the current place's photo (which opens `/places`). The button slides the same side menu in from the left over the page, behind a dim scrim; a row, the scrim, Esc or any navigation closes it. The button wears a row's dot so its news still shows.

**Every page starts with the same header** (MESITA-6781, Pato's canvas): a wine band (`#940543`) with the page's name in the display serif and one line, both white (`PageHeader`; on a place page `PlaceTabTitle` fills it). Page actions sit at its top right (`HeaderActions`); below `lg` they wrap into a row under the title, each 44 px tall. The shared kits behind these pieces are described in [Design](../design/README.md).

## How the console loads

- **The wall.** Only `/`, `/auth/*` and `/api/version` are public (`src/proxy.ts`). The console layout, `src/app/(console)/layout.tsx`, reads the session and the identity (`business-identity-get`) together on every console page.
- **A place page** is the place layout (`src/app/(console)/places/[id]/layout.tsx`, which reads the place once with `business-place-get`) plus the page's own Edge Function. Moving between pages of one place re-runs only the page's read. Every click inside a place paints a loading skeleton at once.
- **The callers.** Every Edge Function call is a server action in `src/lib/api/`, one file per area: `identity`, `claim`, `team`, `premier`, `verifications` (staff), `payments`, `credit`, `monitor`, `views` and `bids`. Each goes through `efInvoke` (`src/lib/supabase-ef.ts`) and answers the `Result` of `src/lib/api/core.ts`.
- **Only the server refuses.** Every place door checks access on the server (`_shared/business/place-access.ts`); a person who does not run the place and is not staff gets 404. Only a place the server refused reaches the not-found page, and only then does the menu forget the place.
- **New builds.** The bundle carries its build's commit; `components/shell/DeploymentWatcher.tsx` compares it with `/api/version` when the window comes back into focus. On a mismatch it reloads at the next screen change or when the page goes hidden, but never over unsaved edits, and the hidden reload waits while a field has focus or still holds typed text.
- **Kept warm.** A Supabase function that has been idle starts cold and answers slowly. The pg_cron job `keep-console-warm` pings the first-load functions of both consoles every 30 seconds during Mexico City's waking hours. The ping carries `x-mesita-warm: 1`, which `serveJson` answers with a 204 before any auth or read. Kill switch: `select cron.unschedule('keep-console-warm')`. Pages whose functions are not on the list pay the cold start after idle.
- **Shared backend.** The profile save (`_shared/places/place-update-apply.ts`), the overview read (`_shared/places/place-overview.ts`) and the Premier flows (`_shared/premier/`) serve the admin, guest and business doors alike.

## Routes

The pages are `/`, `/auth/post-signin`, `/places`, `/add`, `/account`, `/claim/<id>`, `/join/<id>` (a team invite's link, [Invites](../managers/invites.md)), `/organizations`, `/organizations/<id>` and, under `/places/<id>/`: bids, profile, premier, payments and admin, and Activity's sub-pages under `/places/<id>/activity/`: customers, views, visits, vouchers, past-bids, gifts, payouts and money. Every link, router call and Stripe return URL builds its path in `src/lib/routes.ts`.

Old addresses redirect in one hop, query kept, from the `REDIRECTS` table in `next.config.ts`: `/more`, `/products`, `/settings`, `/payments`, `/prepayments`, `/rewards`, `/claim`, `/internal` and `/admin` go to `/places`; `/places/<id>` and …/preview go to Profile; …/billing to Premier; …/all, …/future, …/products and …/soon to Profile; …/general, …/reservations and …/settings to Profile's Settings pill; …/rewards, …/discounts and …/stories to Commerce; …/transactions to Card payments; …/internal to Admin. A few page files redirect themselves: …/inbox to the page a place opens on (Bids, or Customers while the `bids` flag is off), …/credits to Commerce's Credit card, …/onboard to Commerce, …/reviews to Profile's reviews.

## Gone

Do not rebuild: General (MESITA-7443: its switches are Profile › Settings, its team is the Organization page, Leave is on Account), the Inbox (its live bids are the Bids page, its setup step is Commerce, its payouts are Activity › Payouts; MESITA-6781), Billing (Mesita never bills a place for the console), the Soon page, Rewards and Discounts, the Wallet mock, the Table QR, the place code, Stories, the Onboard page and the cross-place claim requests page.
