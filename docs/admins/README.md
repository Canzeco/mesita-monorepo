# Admins

The admin console, `apps/web-admin`, served at admin.mesita.ai, is where Mesita's operators run the whole platform alone. An operator is a **super admin**: a Google account whose email is on the `super_admins` list. The console is for lists and live settings: it finds and refreshes places in bulk, approves credit lines, lists people, edits every live setting the server reads, and watches logs and vendor spend. It never shows a place's own pages; a place opens in Mesita Business (`apps/web-business`) at `/places/<id>/…`, where staff also get a private Admin tab.

Every page reads and writes through `admin-*` Edge Functions (the prefix is the access rule: only a super admin passes). Configuration pages share one pattern: the page reads its section of `app_config` through `admin-config-get` on the server, the admin edits a form, and Save sends only what changed through `admin-config-update`, carrying the time the page loaded the settings. If anyone saved in between, the server answers 409 `config_conflict` and writes nothing, and the page says to reload. A control that is saved but not read by any code says so beside itself ("Not wired"); one that the server obeys says "Enforced".

The rail has six groups, defined in code in `apps/web-admin/src/components/Sidebar.tsx`: **Places**, **People**, **Payouts**, **Configurations**, **System** and **Activity**, with Account at the foot. Design rules every console page follows live in [Design](../design/README.md).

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
- Referrals (`/partners`): partners, their codes and commissions. [Credit Lines and People](credit-lines-and-people.md)
- Admins (`/admin-config`): who may use this console. [Access and navigation](access-and-navigation.md)

**Payouts**

- Referrals (`/payouts/referrals`): pay people what their codes earned. [Payouts](payouts.md)
- Refunds (`/payouts/refunds`): pay guests the credit of a restaurant whose Commerce account ended. [Payouts](payouts.md)

**Configurations**

- Models (`/models-config`): which AI model each running job uses. [Configurations](configurations.md)
- Atlas (`/families`): Mesita families, Google categories and tags. [Configurations](configurations.md)
- Creation (`/enricher-config/creation`): how a new place is created. [Configurations](configurations.md)
- Updation (`/enricher-config/uprich`): when Fast Update, Deep Update and Rebuild run. [Configurations](configurations.md)
- Edition (`/edition-config`): the safety checks on hand-uploaded photos and typed text, and the photo limits. [Configurations](configurations.md)
- Discovery (`/filters-config`): the score, lanes, feeds, map and search bars. [Configurations](configurations.md)
- Memo (`/memo-config`): the chat agent's voice and its search. [Configurations](configurations.md)
- Reservations (`/reservations-config`): the reservation voice agents and their calls. [Configurations](configurations.md)
- Payments (`/payments`): every price on the platform, what every place sells, the money switches, checkout copy, sales, money issues, the add and upgrade funnels. [Configurations](configurations.md), [Money and Notifications](money-and-notifications.md)

**System**

- Database (`/manage-database`): reset the whole environment. [System and Activity](system-and-activity.md)
- Notifications (`/notifications`): which events send a push. [Money and Notifications](money-and-notifications.md)
- Limits (`/security`): every rate limit, its recent hits, suspended guests. [Limits](limits.md)

**Activity**

- Logs (`/logs`): reservations needing attention, Google IDs to look at, the recent activity feed, the Enrichment workflow's raw lines. [System and Activity](system-and-activity.md)
- Ping (`/billing-test`): checks every paid vendor's key and balance, and Apify usage. [System and Activity](system-and-activity.md)
- Cost (`/cost`): what one place costs Mesita in vendor calls. [System and Activity](system-and-activity.md)

## Topics

- [Access and navigation](access-and-navigation.md)
- [Places: Multiple Places, Single Place and Reservations](places.md)
- [Credit Lines and the People pages](credit-lines-and-people.md)
- [Reports](reports.md)
- [Payouts](payouts.md)
- [Configurations](configurations.md)
- [Money and Notifications settings](money-and-notifications.md)
- [Limits](limits.md)
- [System and Activity](system-and-activity.md)
- [Page notes: manage pages](page-notes-manage.md)
- [Page notes: configuration pages](page-notes-config.md)
