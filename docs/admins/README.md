# Admins

The admin console, `apps/web-admin`, served at admin.mesita.ai, is where Mesita's operators run the whole platform alone. An operator is a **super admin**: a Google account whose email is on the `super_admins` list. The console is for lists and live settings: it finds and refreshes places in bulk, approves credit lines, lists people, edits every live setting the server reads, and watches logs and vendor spend. It never shows a place's own pages; a place opens in Mesita Business (`apps/web-business`) at `/places/<id>/…`, where staff also get a private Admin tab.

Every page reads and writes through `admin-*` Edge Functions (the prefix is the access rule: only a super admin passes). Configuration pages share one pattern: the page reads its section of `app_config` through `admin-config-get` on the server, the admin edits a form, and Save sends only what changed through `admin-config-update`, carrying the time the page loaded the settings. If anyone saved in between, the server answers 409 `config_conflict` and writes nothing, and the page says to reload. A control that is saved but not read by any code says so beside itself ("Not wired"); one that the server obeys says "Enforced".

The rail has four groups, defined in code in `apps/web-admin/src/components/Sidebar.tsx`: **Places**, **People**, **Settings** and **Activity**, with Account at the foot (Pato, 2026-12-17, MESITA-7316; Payouts, Configurations and System were groups before). Places and People are what staff look up; Settings is every page where something is set; Activity is what happened. Memo's page (`/memo-config`, the chat agent's voice and its search) is off the rail while Memo chat is switched off; its address still opens it. Design rules every console page follows live in [Design](../design/README.md).

## Page map

**Places**

- Multiple Places (`/manage-multiple`): find places on Google or Mesita and create, refresh, show, hide or archive them in bulk. [Places](places.md)
- Single Place (`/manage-single`): find one place by name or Google Place ID, then create, enrich or open it. [Places](places.md)
- Reservations (`/manage-reservations`): every reservation ticket, newest first, with its call log. [Places](places.md)
- Credit Lines (`/credit-lines`): approve, reject, end or grant credit lines; switch a place's sales off; close a place. [Credit Lines and People](credit-lines-and-people.md)

**People**

- Consumers (`/consumers`): every guest account. [Credit Lines and People](credit-lines-and-people.md)
- Managers (`/managers`): everyone who runs a place on Mesita Business. [Credit Lines and People](credit-lines-and-people.md)
- Verifications (`/verifications`): people waiting to be confirmed as running a place. [Credit Lines and People](credit-lines-and-people.md)
- Reports (`/reports`): what guests and places report, by category, until staff resolve it. [Reports](reports.md)
- Admins (`/admin-config`): who may use this console. [Access and navigation](access-and-navigation.md)

**Settings**

- Models (`/models-config`): which AI model each running job uses. [Settings](configurations.md)
- Atlas (`/families`): Mesita families, Google categories and tags. [Settings](configurations.md)
- Creation (`/enricher-config/creation`): how a new place is created. [Settings](configurations.md)
- Updation (`/enricher-config/uprich`): when Fast Update, Deep Update and Rebuild run. [Settings](configurations.md)
- Edition (`/edition-config`): the safety checks on hand-uploaded photos and typed text, and the photo limits. [Settings](configurations.md)
- Cost (`/cost`): what one place costs Mesita in vendor calls. [System and Activity](system-and-activity.md)
- Discovery (`/filters-config`): the score, lanes, feeds, map and search bars. [Settings](configurations.md)
- Reservations (`/reservations-config`): the reservation voice agents and their calls. [Settings](configurations.md)
- Prices (`/payments`): every price on the platform, the prepay preview, the money switches and checkout copy. [Settings](configurations.md), [Money and Notifications](money-and-notifications.md)
- Notifications (`/notifications`): which events send a push. [Money and Notifications](money-and-notifications.md)
- Limits (`/security`): every rate limit, its recent hits, suspended guests. [Limits](limits.md)
- Database (`/manage-database`): reset the whole environment. [System and Activity](system-and-activity.md)

**Activity**

- Logs (`/logs`): three tabs. Activity: reservations needing attention, Google IDs to look at, the recent feed, the Enrichment workflow's raw lines. Sales: voucher sales, the Pay Bill offer, money issues, places added per week, the add and upgrade funnels. Refunds: pay guests the credit of a restaurant whose Commerce account ended. [System and Activity](system-and-activity.md), [Payouts](payouts.md)
- Ping (`/billing-test`): checks every paid vendor's key and balance, and Apify usage. [System and Activity](system-and-activity.md)

## Topics

- [Access and navigation](access-and-navigation.md)
- [Places: Multiple Places, Single Place and Reservations](places.md)
- [Credit Lines and the People pages](credit-lines-and-people.md)
- [Reports](reports.md)
- [Payouts](payouts.md)
- [Settings](configurations.md)
- [Money and Notifications settings](money-and-notifications.md)
- [Limits](limits.md)
- [System and Activity](system-and-activity.md)
- [Page notes: manage pages](page-notes-manage.md)
- [Page notes: configuration pages](page-notes-config.md)
