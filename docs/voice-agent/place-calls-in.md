# Place calls in

When the caller id is a place's number, a3 serves the place lane ([Who is calling](who-is-calling.md)): it finds a table from whatever the place remembers, cancels it, or asks the guest to accept a change of time or party size. Every write waits for the place's answer to a read-back, and the workflow, not the model, enforces that wait.

## Finding a reservation

`a4_find_reservation` (Edge Function `agent-place-reservation-find`) takes any of the name the table is under, the day and the hour as spoken, and the party size, and ranks that place's book from six hours ago onward (`_shared/reservations/reservation-search.ts`). It is a ranked match over structured reservations, not a text search.

- **Days:** `hoy`, `mañana`, `pasado mañana`, a weekday (Spanish or English), "21 de noviembre", "el 21" (the next 21st on or after today), 21/11 or YYYY-MM-DD. A number beats a weekday.
- **Hours:** digits or words ("a las ocho", "ocho y media", "nueve y cuarto", "nueve menos cuarto"). "de la tarde" and "de la noche" mean p.m., "de la mañana" a.m.; with neither, 1 to 12 can be either ("8" is 8:00 or 20:00, "12:30" is 12:30 or 00:30).
- **Names** compare without accents, by Spanish sound (b/v, s/z/c, ll/y, silent h, qu/k) and by edit distance, after dropping forms of address (señor, señora, señorita, sr, sra, srta, don, doña, familia, joven, "a nombre de", and an article before them; "de" stays, as in "de la Cruz").
- **Scoring.** Day, hour and party only raise or lower a score, so a misheard name or a wrong hour still finds the table. **The name is the one hard gate** (`NAME_GATE`): when a name is given and no word of it fits a reservation's name well enough, that reservation is never offered, however well the rest agrees, so "Roberto Méndez, jueves 20:00, 4" cannot find Ana López's table. An exact name ranks above a look-alike (Ana before Juana); a cancelled twin ranks just below its live one. At most 3 matches, best first; below the floor (`MATCH_FLOOR`), none.
- **A dictated code** is matched exactly, and only within the caller's place.

Searching by restaurant name from an unknown number is not built: that lane is code-only.

**What a3 says.** When a place names a table by any clue, a3's only words before searching are «Déjeme buscarla.» It never asks for the name first, never offers the code, and never reads, confirms or denies a table from the caller lookup. It reads the best match back once, as a question, and moves to the next match on a no.

## A cancel waits for the place's answer

A found table reaches `a4_cancel_reservation` (`agent-place-reservation-cancel`) only on a yes said after the read-back; "hay que cancelar" said before the reading does not count. That one yes covers both "it's that one" and "cancel it", with no second confirmation. The cancel's read-back already says «Mesita le avisa al comensal», so a call that ends right after still said it. The guest hears through Me › Notifications and, if they asked for calls, a2.

**The wait is structural.** A match is read in a step that speaks (`place_found`, `place_found_again`) and has no edge to a write tool. The answer is heard in a step with `entry_behavior: wait_for_user` (`place_answer`, `place_answer_again`, `place_cancel_answer`), and only those lead to `a4_cancel_reservation` or `a4_change_reservation`. A no with another match left goes back to the reading step. ElevenLabs judges a step's edges as the step is entered, in parallel with what it says, so each waiting step is entered on something already true then ("the search found something"), never on "you just read it", because an LLM edge alone can fire on a3's own turn. `index.test.ts` pins the shape.

**Two searches at most.** The second search runs in its own step (`place_find_again` → `place_found_again`), which cannot search again. If it also finds nothing, a3 says «No la encuentro. Si tiene el código de Mesita de esa reservación, vuelva a llamar y me lo dicta.» and hangs up. Business › Reservations has no list of tables, so a3 never sends a place there to find one.

## A place can ask to change a table

After the yes to the read-back, a place that wants another time or day, or another party size, for a **confirmed** table gets `a4_change_reservation` (`agent-place-reservation-change`). A new time or party said before the read-back counts as said. a3 never tells a place that the guest changes it in the app.

- **Nothing moves yet.** The proposal is a row in `reservation_changes` (status proposed, accepted, declined, expired or replaced; the new time, party size, note and deadline). The newest row is the reservation's change; a new proposal marks an open one replaced. The guest gets a Me › Notifications row ("asked to change your table") and its push, and the reservation page shows old → new with Accept and Decline (`consumer-reservation-confirm`, `change: accept | decline`). No a2 call: the app tells the guest.
- **Accept** moves the table at once, with no call to the place, since the place offered it.
- **Decline, or no answer, keeps the original table**, because releasing it would punish the guest for the place's request. a1 calls the place with `change_declined` to say the table stands; if the place cannot hold it, it cancels on a3's line and the guest hears.
- **Deadline.** The guest has until 2 hours before the earlier of the two times, and at most 24 hours. The minute cron expires an unanswered proposal like a decline. With under 15 minutes left to answer, the tool answers `too_late` and a3 offers to keep or cancel.
- **Refused too:** another place's code (reads as not found), a table not yet confirmed, and a new time under 30 minutes away.

Logic and access checks are in `_shared/reservations/reservation-change.ts`, pinned by its unit tests and the simulated calls "change: the place moves a table to another hour", "change: too late to ask the guest" and "tells the place the guest kept the original table". The search is pinned by unit tests and the "search: …" simulated calls (misheard name, day and hour with no name, two matches, confirm and cancel in one breath, a no never cancels, no match, English).
