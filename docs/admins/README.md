# Admins

The admin console, `apps/web-admin`, served at admin.mesita.ai, is where Mesita's operators run the whole platform alone. An operator is a **super admin**: a Google account whose email is on the `super_admins` list. The console is for lists and live settings: it finds and refreshes places in bulk, approves credit lines, lists people, edits every live setting the server reads, and watches logs and vendor spend. It never shows a place's own pages; a place opens in Mesita Business (`apps/web-business`) at `/places/<id>/…`, where staff also get a private Admin tab.

Every page reads and writes through `admin-*` Edge Functions (the prefix is the access rule: only a super admin passes). Configuration pages share one pattern: the page reads its section of `app_config` through `admin-config-get` on the server, the admin edits a form, and Save sends only what changed through `admin-config-update`, carrying the time the page loaded the settings. If anyone saved in between, the server answers 409 `config_conflict` and writes nothing, and the page says to reload. A control that is saved but not read by any code says so beside itself ("Not wired"); one that the server obeys says "Enforced".

The rail has six groups, defined in code in `apps/web-admin/src/components/Sidebar.tsx`, with Account at the foot (Pato, 2026-12-18, MESITA-7364; four groups for a day before, MESITA-7316). **Objects** is what staff look up: places and people. **Settings** is every page where something is set. **Revisions** is what waits for staff's answer. **Activity** is what happened. **Analysis** is what things cost and whether the vendors answer. **Database** stands alone, because it is the dangerous one. Memo's page (`/memo-config`, the chat agent's voice and search) is off the rail while Memo chat is switched off.

## Page map

**Objects**

- Multiple Places (`/manage-multiple`): find places on Google or Mesita and create, refresh, show, hide or archive them in bulk. [Places](places.md)
- Single Place (`/manage-single`): find one place by name or Google Place ID, then create, enrich or open it. [Places](places.md)
- Consumers (`/consumers`): every guest account. [Commerce and People](credit-lines-and-people.md)
- Managers (`/managers`): everyone who runs a place on Mesita Business. [Commerce and People](credit-lines-and-people.md)
- Admins (`/admin-config`): who may use this console. [Access and navigation](access-and-navigation.md)

**Settings**

- Places: one row, four pages that share the title Places and a tab row. [Settings](configurations.md)
  - Categories (`/families`): Mesita families, Google categories and tags.
  - Creation (`/enricher-config/creation`): how a new place is created.
  - Updation (`/enricher-config/uprich`): when Fast Update, Deep Update and Rebuild run.
  - Edition (`/edition-config`): the safety checks on hand-uploaded photos and typed text, and the photo limits.
- Discovery (`/filters-config`): the score, lanes, feeds, map and search bars. [Settings](configurations.md)
- Reservations (`/reservations-config`): the reservation voice agents and their calls. [Settings](configurations.md)
- Prices (`/payments`): every price on the platform, the money switches and checkout copy. [Settings](configurations.md), [Money and Notifications](money-and-notifications.md)
- Notifications (`/notifications`): which events send a push. [Money and Notifications](money-and-notifications.md)
- Limits (`/security`): every rate limit and its recent hits. [Limits](limits.md)

**Revisions**

- Verifications (`/verifications`): people waiting to be confirmed as running a place. [Commerce and People](credit-lines-and-people.md)
- Commerce (`/credit-lines`; the row read Credit Lines until MESITA-7364): approve, reject, end or grant credit lines; switch a place's sales off; close a place. [Commerce and People](credit-lines-and-people.md)
- Reports (`/reports`): what guests and places report, by category, until staff resolve it. [Reports](reports.md)

**Activity**

- Logs (`/logs`): reservations needing attention, Google IDs to look at, the recent feed, the Enrichment workflow's raw lines. [System and Activity](system-and-activity.md)
- Tickets (`/tickets`): two tabs. Sales: voucher sales, the Pay Bill offer, money issues, places added per week, the add and upgrade funnels. Refunds: pay guests the credit of a restaurant whose Commerce account ended. [System and Activity](system-and-activity.md), [Payouts](payouts.md)
- Reservations (`/manage-reservations`): every reservation ticket, newest first, with its call log. [Places](places.md)

**Analysis**

- Cost (`/cost`): what one place costs Mesita in vendor calls, and what a reservation call costs. [System and Activity](system-and-activity.md)
- Ping (`/billing-test`): checks every paid vendor's key and balance, and Apify usage. [System and Activity](system-and-activity.md)

**Database**

- Reset (`/manage-database`): reset the whole environment. [System and Activity](system-and-activity.md)

## Topics

- [Access and navigation](access-and-navigation.md)
- [Places: Multiple Places, Single Place and Reservations](places.md)
- [Commerce and the People pages](credit-lines-and-people.md)
- [Reports](reports.md)
- [Payouts](payouts.md)
- [Settings](configurations.md)
- [Money and Notifications settings](money-and-notifications.md)
- [Limits](limits.md)
- [System and Activity](system-and-activity.md)
- [Page notes: manage pages](page-notes-manage.md)
- [Page notes: configuration pages](page-notes-config.md)
