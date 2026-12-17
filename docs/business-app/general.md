# General

General (`/places/<id>/general`) is the place's settings page: reservations and visibility, the team, and Leave place. Its header line reads "Reservations, visibility and your team.", and **All products** is a quiet pill at the header's right. The page shows no amounts.

## Layout

Full width (`PlaceScroll`), one column at every width: Reservations, Visibility, Team, Leave place last. Every card is one pattern (`SettingsRows`): a title, then hairline rows of a grey label · the value · at most one quiet pill or switch (on a phone the label and its control share the first line, the value under them). Each card keeps an anchor: `#reservations`, `#settings` (Team). The addresses …/reservations and …/settings redirect to their anchors.

## The cards, in order

**Reservations** (`reservations/ReservationsPanel.tsx`), then **Visibility** in a card of its own under it (MESITA-6693, Pato: "visibility on its own box"):

- **Table requests**: the word On or Off over one grey line, with a switch. It saves the moment it flips, as the operator's answer, so a later Enrich cannot reopen or close bookings.
- **Booking phone**: the number the Reservationist dials and where it comes from, with **Change** (or **Add** when there is none). The field opens on that tap with Save, Cancel and, for a number of the place's own, **Use Google's number**. The server stores it as E.164. How booking works is [Reservations](../reservations/README.md) and [Voice agent](../voice-agent/README.md).
- **Visibility**: a status box, green "Visible to guests" or amber "Hidden from guests by Mesita". Only staff change it, on [Admin](admin.md).

**No Notifications card** (Pato, 2026-12-17, MESITA-7231: "we have no notifications"). The website sends nothing to a place's team; the pushes went to the Mesita Business phone app, which is deprecated. The member's switches still exist on the server ([Switches](../notifications/switches.md#a-team-members-own-switches)) for that app.

**Team** (`components/team/TeamCard.tsx`): its grey line says who you are here (the owner, an editor, a viewer, or Mesita staff). Then the owner and the members as rows, your own reading "<name> · You" beside its role; for the owner and staff a member's role is an Editor/Viewer picker (`business-member-role-set`). Then a **Members** row ("Only the owner so far." or "N besides the owner, invites included.") whose **Add member** opens a field for one or more Google emails and a choice of Editor or Viewer; each email gets an invite and a Mesita email with a join link (`business-editor-invite`, [Invites](../managers/invites.md)). Open invites show their role, with Resend and Cancel (`business-member-remove`). **Make owner** hands the place to an editor or a viewer (`business-owner-transfer`; the old owner becomes an editor). Two-tap actions arm on the first tap and disarm on blur, Escape or after five quiet seconds. There is no Revoke of the owner here: that is a staff action on Admin. The team's rules are [Managers](../managers/README.md).

**Leave place** (`settings/LeavePlace.tsx`): last, not for Mesita staff. It asks in a danger confirm dialog (`business-place-leave`); a refusal stays in the dialog. On success the menu forgets the place and opens Places.

## All products

**All** (`/places/<id>/all`, the All products pill) lists every Mesita product in two sections, current and coming, each heading with its count and one line. A current product opens its page; a coming one wears a grey Coming box. It reads nothing from the server. …/soon, …/future and …/products redirect there.
