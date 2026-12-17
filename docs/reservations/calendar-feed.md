# The calendar feed

A guest can put their confirmed Mesita tables in Google Calendar, Apple Calendar or Outlook. Each calendar subscribes to a private iCal link; Mesita serves the guest's confirmed tables on it, and the calendar adds, moves and removes them on its own refreshes. It is a feed, not a Google sign-in, so it needs no Google app review and Mesita never writes into anyone's calendar directly.

## Where the guest finds it

- **Me › Reservations › Calendar** and **Me › Settings › Integrations**, the same rows (`Calendars` in `apps/mobile/shared/src/features/settings/components/calendars.tsx`, reading `features/reservations/calendar.ts`). It lists Google Calendar, Apple Calendar and Outlook, in that fixed order (`ROWS`), each with its own app icon (`calendar-mark.tsx`, MESITA-7256), and no other calendar. The old address `/me/calendar` forwards there.
- **Add to calendar**, the button on a confirmed reservation's page while the table is still ahead, which opens the sheet Keep in your calendar (`features/reservations/screens/keep-in-calendar.tsx`). It offers the same three, the phone's own calendar first (Apple on iOS, Google elsewhere). A tap subscribes that calendar to the guest's feed, or switches a connected-but-off one back on, so every confirmed table from then on appears by itself. Once that calendar has read its link, its row reads "In your Google Calendar" over when it last synced; coming back from the calendar app, the page asks again, so a calendar that just subscribed shows at once.

## Connecting and switching off

A calendar that has never read its link shows **Add**, which opens that calendar's own subscribe page (Google's `?cid=` page, a `webcal://` link for Apple, Outlook's add-from-web page). Once it has read the link, its row becomes a switch with when it last synced. Turning one off asks first ("Turn off Google Calendar? Your Mesita tables are removed from Google Calendar on its next sync."); turning it on does not. Off makes that link serve an empty calendar, so the calendar deletes Mesita's tables on its next refresh. **Make new links** (a quiet underlined link under the card) replaces every token; the old links stop working. A refused switch or a calendar app that would not open is said as an error line, never silence.

## What the feed lists

Confirmed tables only, from four hours ago onward (`PASSED_GRACE_MS`), never test tickets, at most 200, soonest first. Each is a two-hour event whose UID is the reservation id, so a calendar moves it in place instead of duplicating it. A reschedule puts the ticket back to pending, so the old day leaves on the next refresh and the new day appears once the place confirms. A cancelled table leaves. Tables are removed, never greyed out: a subscribed calendar takes no per-event colour, and Google hides cancelled entries anyway.

**Refresh** is each calendar's own business: Google refreshes on its own schedule (often 8–24 hours), Apple and Outlook sooner. There is no instant push without a Google sign-in.

## Code

- Table `consumer_calendar_feeds`: one row per guest and calendar, with its token, an `off` flag and when it was last read. Service role only.
- `consumer-calendar-link-get` (signed-in guest) makes, reads, switches or resets the tokens (`_shared/reservations/calendar-links.ts`, `calendar-feeds.ts`).
- `public-calendar-feed-get` is public: it answers `text/calendar` for a good token and a plain 404 for a wrong one, and stamps the read (`_shared/reservations/ical-feed.ts`, the file built by `ics.ts`).
