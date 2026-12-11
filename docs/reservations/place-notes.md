# Place notes

Place notes are Mesita's memory of how one place handles reservations, so the agent never asks the same thing twice. They are a summary of everything learned on the calls, never a log of each call: one short Spanish text per place, rewritten after every call. Table `place_reservation_notes` (service role only); code in `_shared/places/place-notes.ts`.

## How they are written

After every finished call with a place (a1 calling out, or a3 answering a call from a place's number, for each place behind a shared front desk), `webhook-elevenlabs-post-call` hands the transcript to a model chosen on Admin › Models. The model rewrites the whole text from the old notes plus the new call:

- at most 1,200 characters (`PLACE_NOTES_MAX_CHARS`), in Spanish because the agents speak Spanish;
- under four headings, skipping any that is empty: **Mesas** (inside, terrace, bar, private rooms, big tables) · **Reglas para reservar** (largest party, notice needed, deposit or card, tolerance, time at the table, hours they don't book) · **Cómo contactarlos** · **Otros**;
- only facts the place's staff said, never invented or inferred;
- never a guest's name, phone, booking date or code;
- when the call contradicts the notes, the call wins.

A call where the place said nothing, or taught nothing new, leaves the notes as they are. The same call is never applied twice.

## How they are read

- a1 gets them as the call variable `venue_notes`.
- a3 gets them from its caller check (`place.notes`); a shared desk's notes are each prefixed with the place's name.

**Who wins:** what the owner set in Mesita Business (the switch and the booking phone, [The place's side](place-side.md)) beats the notes, and what the place says on today's call beats what the notes say.

## Limits

- Only the post-call webhook writes them; a call the minute cron had to read by itself loses that update.
- They are written during test calls too.
- There is no admin screen to read or correct them.
