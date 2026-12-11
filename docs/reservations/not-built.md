# Not built

What reservations do not do yet, so nobody assumes it exists or builds it by accident.

- **No-show.** A place telling Mesita "they didn't come" is not recorded. A place's "cancel" of a table whose time has passed is refused as a no-show (409 `passed`, [The monthly cap and cancels](reservation-cap.md)) and nothing else happens. Decide who reads a no-show before building it.
- **Retention.** ElevenLabs recordings and transcripts, and the conversation ids on reservations, are kept with no deletion clock. The plan is to delete them after 90 days, before real volume.
- **Direct and online reservations.** Booking through a place's own system or an online booking platform, instead of a phone call, is a later stage. Today every reservation is a phone call by a1.
- **A list of bookings for the place.** Mesita Business shows the switch and the number only; a place learns of a table by phone.
- **Seating.** The ticket has a `seating` field, but nobody asks it, so every ticket carries `any`.
- **Mesita One's Soon perks**, better prepay rates and an MCP connector, are labels only.
