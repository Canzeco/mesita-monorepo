# B. Design commitments

None of this is built ([A](what-exists-today.md)). These are the commitments a build must keep.

- **One place, many events.** Storage is a subcollection of the place (`places/{id}/events`), 1:N, never a sibling of `places`. Google Place ID remains the place's only external spine; an event has its own id under that place. Recurring (every Friday DJ) is a rule that materializes dated **instances**. The guest sees the instance, never the rule.
- **Who writes.** Admin, the same pattern as menus. A scrape of the place's Instagram or site "what's on" is staged: no new Enricher step until a scraper exists. Google has no reliable restaurant-events spine; do not invent one.
- **No new ticket.** An RSVP is a reservation ticket with an optional `event_id`. There is no `event_tickets` table. A walk-in needs no ticket.
- **Surfaces reuse, they do not grow.** Place Overview carries a Tonight / upcoming rail (the happening sits next to hours, not next to the menu). Reserve can bind a reservation to an instance. The phone's Bookings tab already lists those RSVPs. Search's Filters can later prefer places with a live instance; that is staged. No Home › Events pill, no Me tile, no second action. Cover is display-only (cash at the door); Mesita never holds that money.
- **No Events Config until there is an engine.** Home's Social lens stays the members' feed until an events engine exists; that engine's settings arrive with it.
- **Open.** These decide scrape vs manual-only, and whether capacity is real: is v1 admin-entered only until a scraper exists? Does an instance carry a capacity that the Reservations Agent must honour, or is an RSVP informational?

Out of scope, cut 2026-10-10: the visit side of events (a walk-in as a visit ticket, rewards for showing up, the business manager as a writer).
