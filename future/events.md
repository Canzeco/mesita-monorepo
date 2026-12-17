# Events

**State: designed, not built.** No guest can see an event anywhere in Mesita.

The design has its own folder: **[Docs › Events](../docs/events/README.md)**. It stays there because it also explains which things already called "events" are not this. This file is the summary, so the list of future systems is complete.

## What it is

**Something a place hosts on a date:** a DJ night, live music, a tasting, a brunch, a club night. It has a name and a time, and it may have a cover charge paid at the door.

An event is not a second kind of thing beside the place. It always belongs to one place. A cooking class at a restaurant is an event of that restaurant.

## How it would work

### The guest

- Opens a place and sees **Tonight / upcoming**, next to the hours.
- Taps Reserve and holds a spot for that night. It is an ordinary reservation that also names the event. It appears in Me › Reservations like any other.
- Pays the cover in cash at the door. Mesita shows the price and never holds that money.

### The place

Tells Mesita what is on. In the first version it does not write events itself.

### Mesita's staff

Enter the events, the same way they manage menus. An event that repeats, such as every Friday's DJ, is written once as a rule. Guests see only the dates, never the rule.

## What exists today

Nothing a guest can see: no table, no function, no page. Two small traces are in the code:

- Discovery lists a source called Mesita Social Search, described as "Events that places host". It is marked not live, and nothing reads it.
- Night clubs, live music venues and karaoke bars are already on Mesita as **places**. That says what the place is, not what is on tonight.

The whole account is in [What exists today](../docs/events/what-exists-today.md).

## What is decided

The commitments are in [Design commitments](../docs/events/design-commitments.md). In short:

- One place has many events, and they are stored under the place.
- A reservation gets an optional `event_id`. There is no new kind of ticket.
- The cover is only shown.
- No Events button on Home, no tile on Me, no second button on a place.
- No settings page until something uses it.

## What was cut

Treating a person who walks in as a ticket, paying guests for showing up, and letting a place's managers write events.

## What is missing

1. The data: the rules, the dates and who entered them.
2. The staff's page to enter them.
3. The rail on the place's page, on the phone and on the web.
4. The link from a reservation to an event, and what the voice agent says about it when it calls the place.
5. Later, reading a place's Instagram or website to find its events, and search that prefers places with something on.

## Why it waits

Events are only useful when they are complete and correct. A wrong date sends a guest to a closed door. Someone has to enter each one by hand, for every place, every week, and Google has no reliable list of a restaurant's events. The time is better spent on places first.

## When to build it

When guests in one city ask what is on tonight, and someone can keep that city's events up to date. **Suggestion:** start with a handful of bars and clubs whose nights repeat, since one rule covers many weeks.

## Steps to build it

1. Answer the two open questions below.
2. Build the data and the staff's page. Enter one month for a few places.
3. Show them on the place's page.
4. Join the reservation to the event, and test the call to the place.
5. Rewrite `docs/events/` as what is live, and delete this file.

## Open questions

- Is the first version only what staff enter, until Mesita can read events by itself?
- Does an event have a number of spots that the reservations agent must respect, or is the reservation only a notice?
- **Who keeps it fresh?** An event that was cancelled and still shows is worse than none. This one is added here; it is not in the design.

## Where the detail lives

[Events](../docs/events/README.md) · [Design commitments](../docs/events/design-commitments.md) · [Reservations](../docs/reservations/README.md).
