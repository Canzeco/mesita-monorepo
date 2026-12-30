# Access and navigation

Only super admins get into the admin console. They sign in with Google, the console checks their account against the `super_admins` list, and every `admin-*` Edge Function checks again on each call. Once in, they move through a rail of six groups. This page covers who the operators are, how sign-in and the checks work, the Admins page that manages the list, and the rail.

## Who the operators are

An operator is a row in `public.super_admins`, keyed by email. A row added by email has no `user_id` until the first Google sign-in with that email binds it; from then on only that auth user passes. Another account that later holds the same email (an email-code sign-up, a re-created account) is refused. No second factor is asked.

## Sign-in and the three walls

1. **The proxy** (`apps/web-admin/src/proxy.ts`, logic in `src/lib/supabase/middleware.ts`) runs on every request. `/` (the sign-in page) and `/auth/*` (the OAuth callback) are always open. Any other page without a session redirects to `/`; a signed-out `/api/*` call answers 401 JSON, "Your session has ended. Sign in again." If the app lacks its Supabase env, every gated path is refused (503 JSON for `/api/*`), never let through.
2. **The layout** (`src/app/(app)/layout.tsx`) reads the session and the identity (`admin-identity-get`) in parallel. A signed-in account that is not a super admin sees a polite "not authorised" card whose only action is Sign out. If the identity check itself fails, the card says it could not verify access.
3. **Every Edge Function** calls `checkSuperAdmin` (`supabase/supabase/functions/_shared/core/auth-super-admin.ts`), usually through `requireAdminRequest`. It passes only when:
   - every identity linked to the account is Google (an account that also holds an email, password or phone identity is refused, since that other door reaches the same user);
   - the email finds a `super_admins` row;
   - the row's `user_id` is this auth user, or the row is unbound and this sign-in binds it.

   A failed read of `super_admins` is an error (500), never "not an admin".

The sign-in page (`/`) is the Mesita logo, "Mesita Admin", and one Google button. A signed-in visitor is sent straight to Multiple Places.

## Admins

**Admins** (`/admin-config`, under Objects) lists who has access and adds or removes people.

- **Add an admin** takes an email and an optional note and calls `admin-admin-grant`. Adding an email already on the list refreshes its note.
- **The table** lists each admin with their note and the date added. Your own row's button reads "You" and is off.
- **Remove** asks first, then calls `admin-admin-revoke`. You cannot remove yourself ("You can't remove your own admin access.") and nobody can remove the last admin ("Can't remove the last remaining admin."); both answer 400.
- The list comes from `admin-admins-list`.

## The rail

After sign-in you land on Multiple Places; the Mesita name at the top of the rail goes there too, and `/central` redirects there. The console uses the Business app's frame with a dark rail, a white header band on each page, and full-width content. The last card of every page is its FAQs, each answer closed until its question is pressed; the page layout draws it (`ConfigPageLayout`, its `faqs`), so no page can skip it or place it elsewhere (Pato, 2026-12-18, MESITA-7449). Below 1024 px the rail becomes a drawer. **Account** (`/account`, the signed-in email and user id, and Sign out) is fixed at the top of the rail, under the Mesita name; only the groups under it scroll (Pato, 2026-12-20, MESITA-7501). It is `TOP_NAV` in `Sidebar.tsx`. The Capabilities page and its switches are gone (Pato, 2026-12-30, MESITA-8177: "kill capabilities toggles"); `/capabilities` lands on Multiple Places.

The six groups (Objects, Settings, Translation, Revisions, Activity, Analysis) and their rows are code (`OBJECTS_NAV`, `SETTINGS_NAV`, `TRANSLATION_NAV`, `REVISIONS_NAV`, `ACTIVITY_NAV` and `ANALYSIS_NAV` in `apps/web-admin/src/components/Sidebar.tsx`); the [README](README.md) maps every page. A rail label never repeats its group's heading, and renaming a label never renames its route, config section or Edge Function. Settings › Places is one page at `/families`. That is why several routes keep older names: Approvals is `/credit-lines`, Admins is `/admin-config`, Etcetera is `/security`, Discovery is `/filters-config`, Ping is `/billing-test`, Prices is `/payments`.

Approvals carries a badge while requests wait, such as "3 · oldest 2d" (capped at "9+"), read once per navigation from the app's `/api/credit-lines-badge` route.

## Off the rail

- `/brand` shows the shipped brand colors and logos; it is reachable by address only.
- Old addresses forward to their current page: bare `/enricher-config` to Creation; retired Discovery sub-pages to Discovery; `/money-issues` to the Money issues card on Issues; `/payouts/refunds`, `/issues?tab=refunds` and `/tickets?tab=refunds` to Refunds; `/tickets?ticket=` to Sales; `/manage-reservations` to Tickets › Reservations; `/payments-config` and `/pricing` to Prices; `/payments-config/credits-limit` to Approvals' All places tab.

## Admin functions outside the console

Some `admin-*` functions are called by Mesita Business, not by this console: the staff-only Admin tab on a place page (in `apps/web-business` and the Business side of `apps/mobile`) uses them to read a place's enrichment, reload reviews and the like. They pass the same `checkSuperAdmin`. That tab is described in [Business app](../business-app/README.md).

## Retired pages

Do not rebuild: the Guests, Money, Analytics, Premier, Story, Flags, Feedback and VIP pages (a guest's feedback is a category on [Reports](reports.md)). A feature flag changes by a migration on `app_config.feature_flags` (`_shared/core/flags.ts`), not in the console.
