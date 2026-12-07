# Place notes

- **What they are:** a summary of all the calls, never a record of each: one short text per place about how it handles reservations, so the next call does not ask again. Table `place_reservation_notes` (service role only); code in `_shared/places/place-notes.ts`.
- **Written** after every finished call with the place (a1 out; a3 in when the caller's line is a place's, and then each place of a shared desk): `webhook-elevenlabs-post-call` hands the transcript to the Enricher's model (Admin › Models), which rewrites the whole text from the old notes plus the call. At most 1,200 characters, Spanish, under four headings: Mesas · Reglas para reservar · Cómo contactarlos · Otros. Never a guest's name, phone or booking. A call where the place said nothing, or taught nothing, leaves them as they are. The same call is never counted twice.
- **Read** by the next call: a1 gets them as the call variable `venue_notes`; a3 gets them from its caller check (`place.notes`; a shared desk's are each prefixed with the place's name).
- **Who wins:** what the owner set in Business › Reservations beats the notes; what the place says today beats what the notes say.
- **Limits today:** only the post-call message writes them (a call the cron had to read loses one update); they are written while the test line is on; there is no admin screen to read or correct them yet.
