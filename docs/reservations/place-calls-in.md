# Place calls in

What a3 does when the caller id is a place's number ([The three agents](three-agents.md), the place lane): find a table by what the place remembers, cancel it, or ask the guest to accept a change.

## Finding a reservation

`a4_find_reservation` takes any of the name the table is under, the day and the hour as spoken, and the party size, and ranks that place's book from six hours ago (`_shared/reservations/reservation-search.ts`). It is a ranked match over structured tickets, not a document search.

- **Days:** `hoy`, `mañana`, `pasado mañana`, a weekday (Spanish or English), "21 de noviembre", "el 21" (the next 21st on or after today), 21/11 or YYYY-MM-DD; a number beats a weekday.
- **Hours:** digits or words ("a las ocho", "ocho y media", "nueve y cuarto", "nueve menos cuarto"); "de la tarde"/"de la noche" are p.m., "de la mañana" a.m.; with neither, 1–12 is either ("8" is 8:00 or 20:00, "12:30" is 12:30 or 00:30).
- **Names** compare accent-blind, by Spanish sound (b/v, s/z/c, ll/y, silent h, qu/k) and by edit distance, after dropping how people address them (señor/señora/señorita, sr/sra/srta, don/doña, familia, joven, "a nombre de", and an article before them; "de" stays, as in "de la Cruz").
- **Scoring.** Day, hour and party only raise or lower a score, so a misheard name or a wrong hour still finds the table. **The name is the one hard gate** (`NAME_GATE`): when a name is given and no word of it fits a ticket's name (best word fit under 0.5), that ticket is never offered, however well day, hour and party agree: "Roberto Méndez, jueves 20:00, 4" cannot find Ana López's table. A ticket whose name is the one said ranks above a look-alike (Ana before Juana) whatever the other clues; a cancelled twin ranks just below its live one. At most 3 matches, best first; under the floor (`MATCH_FLOOR`), nothing.
- **A dictated code** is still exact and only within the caller's place. Not built: searching by restaurant name from an unknown number (that lane is code-only).

Pinned by unit tests and simulated place calls (misheard name, day + hour with no name, two matches, confirm and cancel in one breath, no match, English).

**What a3 says.** When a place names one table, by any single clue, a3's only words before searching are «Déjeme buscarla.» It never asks the name first, never offers the code, and never reads, confirms or denies a table from the caller check. a3 reads the best match back once, as a question, and takes the next on a no.

## A cancel waits for the place's answer

A found table reaches `a4_cancel_reservation` only on a yes said after the read-back. "Hay que cancelar" said before the reading does not count. That one yes covers both "it's that one" and "cancel it", with no second confirmation. A cancel's read-back already says "Mesita le avisa al comensal", so a call that ends right after the cancel still said it.

**The wait is structural:** a match is read in a step that speaks (`place_found`, `place_found_again`) and has no way to a write tool. The answer is heard in a step with `entry_behavior: wait_for_user` (`place_answer`, `place_answer_again`, `place_cancel_answer`), and only those lead to `a4_cancel_reservation` or `a4_change_reservation`. A "no" with another match left goes back to the reading step. ElevenLabs judges a step's edges when the step is entered, in parallel with what it says, so each waiting step is entered on something already known then ("the search found something"), never on "you just read it", because an LLM edge alone can fire on a3's own turn; `index.test.ts` pins the shape.

**Two searches at most:** the second search runs in its own workflow step (`place_find_again` → `place_found_again`), which cannot search again. If it also finds nothing, a3 says one fixed line ("No la encuentro. Si tiene el código de Mesita de esa reservación, vuelva a llamar y me lo dicta.") and hangs up, asking nothing more. Business › Reservations has no list of tables, so a3 never sends a place there to find one. Pinned by `index.test.ts` and the simulated calls "a no to the read-back never cancels" and "no match asks once".

## A place can ask to change a table

After the yes to the read-back, a place that wants another time (or day) and/or another party size for a **confirmed** table gets `a4_change_reservation` (`agent-place-reservation-change`). A new time or party size the place said before the read-back counts as said. The reading step never answers a change itself, and a3 never tells a place that the guest changes it in the app.

- **Nothing moves yet.** The proposal is a row in `reservation_changes` (status proposed · accepted · declined · expired · replaced, the new time, party size, note, deadline; the newest row is the reservation's change, and a new proposal marks an open one replaced). The guest gets a Me › Notifications row ("asked to change your table") and the reservation page shows old → new with **Accept / Decline** (`consumer-reservation-confirm`, `change: accept | decline`). No a2 call: the app tells the guest.
- **Accept** moves the table on the spot, with no place call, since the place offered it.
- **Decline or no answer keeps the original table**, since releasing it would punish the guest for the place's own request, and a1 calls the place with call_context `change_declined` to say it stands. If the place cannot hold it, it cancels on a3's line and the guest hears.
- **Deadline.** The guest has until 2 h before the earlier of the two times, at most 24 h. The cron expires an unanswered proposal like a decline. With under 15 min to answer, the tool answers `too_late` and a3 offers to keep or cancel.
- **Refused too:** another place's code (reads as not found), a table not yet confirmed, and a new time under 30 min away.

Logic and ACL in `_shared/reservations/reservation-change.ts`, pinned by its unit tests and simulated calls (moves to 9, too late, a1 tells the place).
