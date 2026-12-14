# Design commitments

None of this is built ([What exists today](what-exists-today.md)). These are the decisions a future events build must keep, and the questions it must answer first.

## The shape

- **One place, many events.** An event belongs to one place and is stored under it (`places/{id}/events` in the place document model), never as a sibling of places. The place's Google Place ID stays its only external key; an event has its own id under that place.
- **Rules and instances.** A recurring event (every Friday's DJ) is a rule that produces dated instances. Guests see instances, never the rule.

## Who writes

- **Admins enter events**, the same way they manage menus.
- Scraping a place's Instagram or website "what's on" is a later stage: no Enricher step until such a scraper exists. Google has no reliable source of restaurant events, so none is assumed.

## No new ticket

An RSVP is a reservation with an optional `event_id`. There is no separate events ticket table. A walk-in needs nothing.

## Surfaces are reused, not added

- The place's **Overview** gets a "Tonight / upcoming" rail, next to the hours, not next to the menu.
- **Reserve** can bind a reservation to an instance, and the phone's **Me › Reservations** lists those reservations like any other.
- **Search** may later prefer places with an event on; that is a later stage.
- No Home Events pill, no Me tile, no second action button on the place.
- **Cover is display-only.** It is paid in cash at the door; Mesita never holds that money.

## No settings until there is an engine

There is no Events section in the admin console. Home's Social chip stays the members' feed until an events engine exists, and that engine's settings arrive with it.

## Open questions

- Is the first version admin-entered only, until a scraper exists?
- Does an instance carry a capacity that the reservations agent must respect, or is an RSVP only informational?

## Out of scope

The visit side of events is cut: treating a walk-in as a visit ticket, rewarding guests for showing up, and letting the place's managers write events.
