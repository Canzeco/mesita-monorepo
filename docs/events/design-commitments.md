# B. Design commitments

- **One place, many events.** Storage is a subcollection of the place (`places/{id}/events`), 1:N, never a sibling of `places`. Google Place ID remains the place's only external spine; an event has its own id under that place. Recurring (every Friday DJ) is a rule that materializes dated **instances** — the guest sees the instance, never the rule.
- **Who writes.** Admin, same pattern as menus. A scrape of the place's Instagram or site “what’s on” is **staged** — no new Enricher step until a scraper exists. Google has no reliable restaurant-events spine; do not invent one.
- **No new ticket.** RSVP **is a reservation ticket** with an optional `event_id`; there is no `event_tickets` table. A walk-in needs no ticket.
- **Surfaces reuse, they do not grow.** Place Overview carries a Tonight / upcoming rail (the happening sits next to hours, not next to the menu). Reserve can bind a reservation to an instance. The Bookings tab (MESITA-5057; `/me/reservations` redirects there) already lists those RSVPs. Search's Filters can later prefer places with a live instance — staged. No Home › Events pill, no Me tile, no second action. Cover is display-only (cash at the door); Mesita never holds that money.
- **No Events Config until there is an engine.** Unbuilt = Soon, not knobs. Home's Social lens stays the members' feed until an events engine exists; that engine's settings arrive with it.
- **Open** (these decide scrape vs manual-only, and whether capacity is real): is v1 admin-entered only until a scraper exists? does an instance carry a capacity that the Reservationist must honour, or is RSVP informational?

**Second Stage, cut 2026-10-10; history at 1305c4b2:** the visit side of events — a walk-in as a visit ticket, rewards for showing up, the business manager as a writer.
