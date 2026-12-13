# General

General (`/places/<id>/general`) is the place's settings page: reservations and visibility, the signed-in member's notifications, the team, its waiter phones, and Leave place. Its header line reads "Reservations, visibility, notifications and your team.", and **All products** is a quiet pill at the header's right. The page shows no amounts.

## Layout

Full width (`PlaceScroll`). From `lg` two columns (`general/columns.ts`, MESITA-6781): the place on the left (Reservations, Visibility, Leave place), its people on the right (Notifications, Team, Waiter phones); below it one stack, Leave place last. Every card is one pattern (`SettingsRows`): a title, then hairline rows of a grey label · the value · at most one quiet pill or switch (on a phone the label and its control share the first line, the value under them). Each card keeps an anchor: `#reservations`, `#notifications`, `#settings` (Team), `#waiter-phones`. The old addresses …/reservations and …/settings redirect to their anchors.

## The cards, in order

**Reservations** (`reservations/ReservationsPanel.tsx`), then **Visibility** in a card of its own under it (MESITA-6693, Pato: "visibility on its own box"):

- **Table requests**: the word On or Off over one grey line, with a switch. It saves the moment it flips, as the operator's answer, so a later Enrich cannot reopen or close bookings.
- **Booking phone**: the number the Reservationist dials and where it comes from, with **Change** (or **Add** when there is none). The field opens on that tap with Save, Cancel and, for a number of the place's own, **Use Google's number**. The server stores it as E.164. How booking works is [Reservations](../reservations/README.md) and [Voice agent](../voice-agent/README.md).
- **Visibility**: a status box, green "Visible to guests" or amber "Hidden from guests by Mesita". Only staff change it, on [Admin](admin.md).

**Notifications** (`general/NotificationsCard.tsx`): one switch per event, **New bid · Voucher sold · Table request · Payout**, each with one line on what it is about. They belong to the signed-in member's own seat (`place_members.notify`), default on, save on the flip (`business-notifications-set`) and come back from `business-place-get` as `notifications`. A live seat decides, not the role: Mesita staff with a seat get the card; without one, `notifications` is null and a save is 409 `no_seat`. Senders to a place's team ask `teamPushAllowed` (`_shared/business/team-push.ts`) per member. The phone's version of this card adds a **Phone settings** row (Allowed or Blocked); the web, where push cannot reach, has none. How pushes work is [Notifications](../notifications/README.md).

**Team** (`components/team/TeamCard.tsx`): its grey line says who you are here ("You are the owner. …", "You are an editor. …", "Mesita staff. …"). Then the owner and editors as rows, your own reading "<name> · You" beside its role box; then an **Editors** row ("None yet." or "N on the team, invites included.") whose **Invite editor** opens an email field. The owner and staff invite editors by Google email (`business-editor-invite`), remove them and cancel invites (`business-member-remove`), and hand the place to an editor with **Make owner** (`business-owner-transfer`; the old owner becomes an editor). Two-tap actions arm on the first tap and disarm on blur, Escape or after five quiet seconds. There is no Revoke of the owner here: that is a staff action on Admin. The team's rules are [Managers](../managers/README.md).

**Waiter phones** (`general/WaiterPhonesCard.tsx`, MESITA-6780): under Team. Only a phone paired here can scan a guest's QR and take their payment. One row per paired phone: its label, then "Paired <date> · Last used <date or Never>". Every member sees the list (`business-waiter-phones-list`, whose `can_manage` says who may act); only the owner and Mesita staff get **Pair a phone** and each row's two-tap **Remove**. **Pair a phone** (`business-waiter-pair-start`; 403 `owner_only`, 409 `too_many`) shows a QR of the pairing link (service.mesita.ai/pair/<token>), the link itself with **Copy link**, and "Scan within 15 minutes with the waiter's phone camera. One QR pairs one phone." The link is good 15 minutes and pairs one phone once. While the QR is open the list is read every 3 seconds; when a new phone appears the card says Paired and closes the QR, and **Done** closes it by hand. **Remove** (`business-waiter-phone-remove`; 404 `not_found`) unpairs the phone and signs it out at once. The card's sentences (the line under the title, the row line, the QR line, Paired, the empty and failed lines, and the three refusals) read from the `general.waiterPhones*` catalog keys in English, Spanish and Portuguese, as the phone's card does (MESITA-6403); the title and the buttons stay English.

**Leave place** (`settings/LeavePlace.tsx`): last, not for Mesita staff. It asks in a danger confirm dialog (`business-place-leave`); a refusal stays in the dialog. On success the menu forgets the place and opens Places.

## All products

**All** (`/places/<id>/all`, the All products pill) lists every Mesita product in two sections, current and coming, each heading with its count and one line. A current product opens its page; a coming one wears a grey Coming box. It reads nothing from the server. …/soon, …/future and …/products redirect there.
