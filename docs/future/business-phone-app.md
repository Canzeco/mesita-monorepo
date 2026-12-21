# Mesita Business, the phone app

**State: coming back for the MVP** (Pato, 2026-12-21, MESITA-7577: "return business app", "yes, both for the mvp"). It is built, never released, and was deprecated from 2026-12-17 to 2026-12-21. Until it opens, places use the website, business.mesita.ai. The PR that opens it (MESITA-7592) moves what is left here into `docs/` and deletes this file.

## What it is

**The Business website as a phone app.** It has the same pages, the same words, the same rules and the same server as business.mesita.ai. It decides nothing of its own: it is the website's twin.

## Who uses what

| Who | Uses today | Once it opens |
| --- | --- | --- |
| Guests | Mesita, the phone app | The same |
| Owners and teams | business.mesita.ai | The website or the app |
| Waiters | A web page that opens when they scan the guest's QR | The same |

## The rule is back

Business has two surfaces again (Rules §2). A change to the website is made in the app too, in the same PR or a linked one, and `closes.yml` asks a one-side PR for a `Business:` line. While the app catches up, a web change carries `Business: MESITA-7577` ([the twin, catching up](../mobile-app/business-app-later.md)).

## The two real differences

| | Website | App |
| --- | --- | --- |
| Push to the team | No | Yes, for [bids](bids.md) |
| Premier | Shows it and sells it | Shows it, sells nothing |

Everything else that differs is a control the phone has of its own: a sheet instead of a window, the photo picker instead of a file picker.

## What is missing

- Everything the website changed after 2026-12-17: Team, Reservations, the Commerce words, Admin's Lifecycle, the new Photos, organizations gone. MESITA-7577's pieces catch each area up.
- The Google Play listing, and the store text for both stores.
- The keys of its production build: Maps and error reports.
- Its two addresses in the list of allowed sign-in returns.
- Proof that a push reaches a team's phones.

## Steps to open it

1. The rule is back (MESITA-7579, done with this page).
2. Each page is compared with the website and corrected.
3. Pato finishes the store listings and the production keys (MESITA-6833).
4. A push is seen reaching a team.
5. It is built for iPhone and Android when Pato says "build", and passes review.
6. The store URLs are set on Vercel and `BUSINESS_APP_OPEN` turns true in both files: the blue bar and the store buttons come back (MESITA-7592).

## Where the detail lives

[The website's twin, catching up](../mobile-app/business-app-later.md) · [Two apps](../mobile-app/two-apps.md) · [Mesita Business](../business-app/README.md), the website.
