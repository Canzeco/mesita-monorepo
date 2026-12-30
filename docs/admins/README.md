# Admins

The admin console, `apps/web-admin`, served at admin.mesita.ai, is where Mesita's operators run the whole platform alone. An operator is a **super admin**: a Google account whose email is on the `super_admins` list. The console is for lists and live settings: it finds and refreshes places in bulk, approves balance limits, lists people, edits every live setting the server reads, and watches logs and vendor spend. It never shows a place's own pages; a place opens in Mesita Business (`apps/web-business`) at `/places/<id>/…`, where staff also get a private Admin tab.

Every page reads and writes through `admin-*` Edge Functions (the prefix is the access rule: only a super admin passes). Configuration pages share one pattern: the page reads its section of `app_config` through `admin-config-get` on the server, the admin edits a form, and Save sends only what changed through `admin-config-update`, carrying the time the page loaded the settings. If anyone saved in between, the server answers 409 `config_conflict` and writes nothing, and the page says to reload. What a page does is explained in its FAQs, the last card, never beside a control (Pato, 2026-12-18, MESITA-7449).

The rail has six groups, defined in code in `apps/web-admin/src/components/Sidebar.tsx`, with Account and Capabilities fixed at the top, under the Mesita name, while the groups scroll (Pato, 2026-12-18, MESITA-7364 and MESITA-7367; Capabilities, 2026-12-22, MESITA-7700). **Objects** is what staff look up: places and people. **Settings** is every page where something is set. **Translation** is what the apps say, on four pages, Business, Service, Consumer and Guest ([Texts from the backend](../languages/backend-texts.md), MESITA-7421). **Revisions** is what waits for staff's answer. **Activity** is what happened. **Analysis** is what things cost and whether the vendors answer. Objects reads Database, Admins, Consumers, Managers, Places, Partner Accounts, Multiple Places (Pato's order, 2026-12-18, MESITA-7416; Organizations left with MESITA-7554, and Commerces and Stripes became Partner Accounts with MESITA-8171); the five between the first and the last are one and the same table (`components/ObjectTable.tsx`): a search over rows and columns, nothing else. Memo's page (`/memo-config`, the chat agent's voice and search) is off the rail while Memo chat is switched off.

## Page map

**At the top**

- Account (`/account`): the signed-in email and Sign out. [Access and navigation](access-and-navigation.md)
- Capabilities (`/capabilities`): four switches, Reservations, Payments, Card and Premier, each hiding a whole product everywhere. [Capabilities](capabilities.md)

**Objects**

- Database (`/manage-database`): the reset of the live backend. [Access and navigation](access-and-navigation.md)
- Admins (`/admin-config`): who may use this console. [Access and navigation](access-and-navigation.md)
- Consumers (`/consumers`): every guest account. [Approvals and People](credit-lines-and-people.md)
- Managers (`/managers`): everyone who runs a place on Mesita Business, one row per place. [Approvals and People](credit-lines-and-people.md)
- Places (`/manage-single`): every place Mesita holds; a name opens it in Mesita Business. [Places](places.md)
- Partner Accounts (`/partner-accounts`): one row per place with a Partner account or a Stripe account: its state, what Stripe still asks for, and its earlier accounts. [Partner Accounts](partner-accounts.md)
- Multiple Places (`/manage-multiple`): search Google, select every place on Mesita, and create, refresh, show, hide or archive places in bulk by Google Place ID. [Places](places.md)

**Settings**

- Places (`/families`): one page of four sections (MESITA-7366). [Settings](configurations.md)
  - Categories: Mesita families, Google categories and tags.
  - Creation: how a new place is created.
  - Updation: when Fast Update, Deep Update and Rebuild run.
  - Edition: the safety checks on hand-uploaded photos and typed text, and the photo limits.
- Discovery (`/filters-config`): the feed table, the Map, the search bars and Social. [Settings](configurations.md)
- Reservations (`/reservations-config`): the reservation voice agents and their calls. [Settings](configurations.md)
- Pricing (`/payments`): every price on the platform and the money rules. [Settings](configurations.md), [Money and Notifications](money-and-notifications.md)
- Limits (`/limits`): every rate limit, its number and its switch. [Limits](limits.md)
- Etcetera (`/security`): the last row, for settings with no page of their own. Today: the feature flags (read-only). [Money and Notifications](money-and-notifications.md)

**Translation**

- One row per app: App (`/translation/consumers`, Mesita App), Guide (`/translation/guest`, mesita.ai), Wallet (`/translation/wallet`, the sentences Mesita Wallet says its own way), Business (`/translation/business`) and Service (`/translation/service`, the waiter page): every text of those apps in English and Spanish, edited and translated with the model. [Texts from the backend](../languages/backend-texts.md)

**Revisions**

- Verifications (`/verifications`): people waiting to be confirmed as running a place. [Approvals and People](credit-lines-and-people.md)
- Approvals (`/credit-lines`; Activations until MESITA-7407): approve, reject or grant [balance limits](../credit-lines/README.md); decide Prepaid and Mesita Capital on their own lists; record and manage a place's advances; switch a place's sales off; close a place. [Approvals and People](credit-lines-and-people.md)
- Reports (`/reports`): what consumers and places report, one list, newest first. [Reports](reports.md)
- Refunds (`/refunds`): what Mesita has to pay consumers whose place closed its Partner account. [Refunds](payouts.md)
- Issues (`/issues`) left the menu (Pato, 2026-12-18, MESITA-7448) and stays at its address: money issues, voucher disputes, reservations needing attention, Google IDs to look at. [System and Activity](system-and-activity.md#issues)

**Activity**

- Tickets (`/tickets`): what happened at every place, in seven tabs: Opens, Likes, Visits, Reservations, Vouchers, Gifts, Payouts. [System and Activity](system-and-activity.md#tickets)
- Sales (`/sales`): every entry in Stripe, Mesita's and each place's, as one plain table, with a button to Stripe Connect. [System and Activity](system-and-activity.md#sales)
- Bids (`/bids`): every bid, where it went, each place's answer and who took it. [Bids](bids.md)
- Logs (`/logs`) left the menu for the moment (Pato, 2026-12-18, MESITA-7412). The page is still at its address.

**Analysis**

- Trends (`/trends`): voucher sales by week, the Pay Bill offer, places added per week, the add and upgrade funnels. [System and Activity](system-and-activity.md#trends)
- Cost (`/cost`): what one place costs Mesita in vendor calls, and what a reservation call costs. [System and Activity](system-and-activity.md)
- Ping (`/billing-test`): checks every paid vendor's key and balance, and Apify usage. [System and Activity](system-and-activity.md)

**Database**

- Reset (`/manage-database`): reset the whole environment. [System and Activity](system-and-activity.md)

## Topics

- [Access and navigation](access-and-navigation.md)
- [Capabilities](capabilities.md)
- [Places, Multiple Places and Reservations](places.md)
- [Approvals and the People pages](credit-lines-and-people.md)
- [Partner Accounts](partner-accounts.md)
- [Reports](reports.md)
- [Refunds](payouts.md)
- [Settings](configurations.md)
- [Money and Notifications settings](money-and-notifications.md)
- [Limits](limits.md)
- [System and Activity](system-and-activity.md)
- [Bids](bids.md)
- [Page notes: manage pages](page-notes-manage.md)
- [Page notes: configuration pages](page-notes-config.md)
