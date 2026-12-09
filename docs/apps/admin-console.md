# B. The admin console

[admin.mesita.ai](http://admin.mesita.ai), the operator's console for running the platform solo (`apps/web-admin`). This page is the frame, the rail and the small pages; the big pages have their own:

- [B.1 Places: Multiple Places and Single Place](admin-console-places.md)
- [B.2 Credit Lines and the People pages](admin-console-credit-lines-and-people.md)
- [B.3 Configurations](admin-console-configurations.md)
- [B.4 Limits](admin-console-limits.md)
- [B.5 Money and Notifications settings](admin-console-money-and-notifications.md)

## Who gets in

Sign-in is Google; only accounts on the `super_admins` list get past it, anyone else sees a polite empty page. The edge proxy is the first wall (MESITA-6021): a signed-out page goes to `/`, a signed-out `/api/*` call answers 401 JSON (the bulk-search callers read it as "Your session has ended. Sign in again."), and without its Supabase env every gated path is refused (503 JSON for `/api/*`), never let through; `/` and `/auth/*` stay open. Every `admin-*` function asks `checkSuperAdmin` (`_shared/core/auth-super-admin.ts`, MESITA-5967): the account must be Google-only (every identity linked to it is Google; an account that also holds an email, password or phone identity is refused, since that other door reaches the same user), its email finds the row, and its auth user must be the row's `user_id`. A row added by email has no `user_id` until the first Google sign-in with that email binds it; from then on another auth user holding the same email (an email-code account, a re-created account) is refused. No MFA is asked.

## The frame and the rail

After sign-in you land on Multiple Places, as does the Mesita name at the top of the rail; the old `/central` redirects there (MESITA-3261). The console wears the Business app's frame with a dark rail (MESITA-3268): a white header band on every page, full-width content. Below 1024px the rail is a drawer. Account (`/account`, who is signed in) sits at the foot of the rail, and only the groups scroll.

The rail is five groups (MESITA-6255, Pato 2026-12-06: "sort this in a better way, better sections"), defined in code in `apps/web-admin/src/components/Sidebar.tsx` (`PLACES_NAV`, `PEOPLE_NAV`, `CONFIGURATIONS_NAV`, `SYSTEM_NAV`, `ACTIVITY_NAV`); this page names them and does not copy the code's order:

- **Places** — Multiple Places, Single Place, Reservations (every reservation ticket, newest first, with its call log; the policy is on Configurations › Reservations) and Credit Lines.
- **People** — Consumers, Managers, Verifications, Referrals (the partners and their codes; route `/partners`) and Admins (`/admin-config`, who may use this console).
- **Configurations** — the live settings, one page each: Models, Atlas, Creation, Updation, Discovery, Reservations, Offers and Pricing (B.3).
- **System** — Database, Notifications (B.5) and Limits (`/security`, B.4).
- **Activity** — Logs, Ping and Cost.

## Database

`/manage-database` resets the whole environment, behind a typed confirmation. It refuses while live money is open or a live Stripe object exists; a signed credit line (only the reset may delete one) and a checkout that never took money and carries no Stripe id do not count (MESITA-6250: a live credit line had deadlocked the reset), and neither does a table the reset keeps (every `admin_reset_preserve` row, such as `platform_stripe_prices`, the live Stripe Prices after pricing go-live; MESITA-6530). The wipe is one call; the file purge runs in slices, and when it stops the card offers "Finish clearing files" instead of another reset. On load the page asks `admin-database-reset` with `{ status: true }` (read-only, no phrase) whether files are left with no place and no guest to own them, so a reload after a stalled purge still offers Finish clearing files.

## Activity

Platform observability: configure on Configurations, watch outcomes here (MESITA-2745). A Configurations page shows settings only, never a log, feed or event list (MESITA-4293, Pato: "dont show me logs in the configurations pages").

- **Logs** (`/logs`): 30-day headline counters (guest opens, social views and saves, operator Create · Update · Enrich · Edit), a **Reservations that need attention** card on top when any ticket failed in a way that does not fix itself (cancel notice, guest call or reminder never placed, booking run died; read from the reservations section of `admin-config-get`), a merged notification feed from `admin-activity-summary-get` (it answers `{windowDays, recentFeed}`), and a collapsed **Enrichment workflow** subsection that still lists Render lines through `admin-logs-list` for deep debugging. The `place_open_events` and `admin_operator_events` tables record every open and operator verb; per-place counts are on the place's Views page in Mesita Business.
- **Ping** (`/billing-test`): one card per paid vendor (Firecrawl, Apify, Twilio, ElevenLabs, OpenAI, Perplexity, Google Places, Render), each checked on its own: is the key set, does the vendor still accept it, how much balance is left. One button runs them all, through `admin-api-health-check`, because the keys live only in Edge Function secrets. Use it when a pipeline run degrades and you need to know which vendor went dark. Below the cards, the **Apify** box (MESITA-2852) loads on open through `admin-apify-usage-get`, read-only, from Apify's own run list, so it counts the Supabase and the Render callers alike: this billing cycle's spend against the monthly limit, spend per day, then one card per scraper Mesita runs (Google Maps = Google reviews, Instagram profile, Instagram posts = Instagram images, Facebook pages) with runs, success rate, succeeded / failed / timed out / aborted, spend, cost and time per run, last run and last problem, over 24 hours, 7, 30 or 90 days. Google images come from Google Places, not Apify, so they have no card.
- **Cost** (`/cost`): published US dollars per place, after Google's free cap. Two sections. **Fixed** is Create, \$0.039, once per new Google place, and it does not start Enrich. **Variable** grows with unique viewers: Fast Update \$0.030, Deep Update \$0.091, Enrich \$0.303. Deep Enrich is that same Enrich run, named on the card, not a second charge. When each variable job runs is Updation's live schedule, read through `admin-config-get` and written in Updation's own words; the closing note counts each job's runs over the first 300 unique viewers on that schedule (`runsInFirstViews` in `cost/prices.ts`, the server's rules: the create is view 0, a view that starts Enrich runs neither Update). When that read fails the page says so and uses the defaults. The page calls no vendor; a page load pays nothing. There is one rate card (MESITA-6004): `cost/prices.ts` exports the per-call rates (Firecrawl search, website scrape, Perplexity Agent); the Cost page's Enrich lines and Updation's per-place estimate (`enricher-config/cost-model.ts`, which carries a Website scrape line, off for Create) are both built from them, so the two pages agree. Updation's Apify Maps line uses the same per-event rate. The Updation estimate prints durations in whole minutes and defaults to 100 reviews.

## Off the rail

`/brand` is the live brand reference (the shipped colors and logos), reachable by address only. Old config addresses (`/general-config`, bare `/enricher-config`, `/enricher-config/enrichment`, `/enricher-config/updating`, any other `/enricher-config/…`, old Multiple Places sub-pages) forward to their current page, and `/payments-config/credits-limit` redirects to Credit Lines' All places tab. `/adea-config`, `/db-config` and `/sourcing-config`, retired in August 2026, answer 404 (MESITA-5759).

**How the console loads** (MESITA-5466): the console layout reads the session and the identity together, in parallel, as the Business app's does (B2 › How the console loads).

History: Guests (MESITA-3846), Money (MESITA-3842), Analytics (MESITA-3848) and Premier (`admin-web-list-premier`) left on 2026-11-14; Story (MESITA-4641) on 2026-11-22; the Flags page on 2026-12-06 (MESITA-6253; a flag now changes by migration, `_shared/core/flags.ts`); Feedback on 2026-12-06 (MESITA-6254); the one Manage list became Places · People · System, and Extra merged into Activity, on 2026-12-06 (MESITA-6255). Do not rebuild them.
