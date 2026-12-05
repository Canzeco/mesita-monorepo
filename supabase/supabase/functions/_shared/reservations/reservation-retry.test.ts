import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  atOrAfterOpening,
  firstCallPlan,
  nextAttemptAt,
  parkedOutOfTime,
  pastExpiryLine,
  tryInTime,
} from "./reservation-retry.ts";

// CDMX (UTC−6, no DST). 2026-08-10 is a Monday.
const ZONE = "America/Mexico_City";
const cdmx = (h: number, m = 0) => new Date(Date.UTC(2026, 7, 10, h + 6, m));
const MON_HOURS = { monday: [{ open: "13:00", close: "22:00" }] };
const min = (n: number) => n * 60_000;

// The protocol (Genesis K2): now, 5 minutes later, 30 minutes after the next
// opening, then every 30 minutes inside opening hours. A wrong step here
// rings a closed restaurant all night or leaves a guest's table untried.

Deno.test("try 1 rings now, including while the place is closed", () => {
  assertEquals(firstCallPlan(MON_HOURS, ZONE, cdmx(21), cdmx(3)).kind, "now");
  assertEquals(firstCallPlan(MON_HOURS, ZONE, cdmx(21), cdmx(14)).kind, "now");
  assertEquals(firstCallPlan(null, ZONE, cdmx(4), cdmx(3)).kind, "now");
});

Deno.test("try 2 is 5 minutes later, open or closed", () => {
  const now = cdmx(9); // Monday 09:00, opens 13:00
  for (const hours of [MON_HOURS, null, {}, { monday: [] }, "junk"]) {
    const r = nextAttemptAt(hours, ZONE, 1, now);
    assertEquals(r.at.getTime(), now.getTime() + min(5), JSON.stringify(hours));
  }
});

Deno.test("try 3 at a closed place is 30 minutes after it next opens", () => {
  const now = cdmx(9, 5); // Monday 09:05, opens 13:00
  const r = nextAttemptAt(MON_HOURS, ZONE, 2, now);
  assertEquals(r.at.getTime(), cdmx(13, 30).getTime());
  assert(r.reason.startsWith("closed"));
});

Deno.test("tries 3 and later at an open place are 30 minutes apart", () => {
  const now = cdmx(14); // Monday 14:00, inside 13–22
  for (const done of [2, 3, 7]) {
    const r = nextAttemptAt(MON_HOURS, ZONE, done, now);
    assertEquals(r.at.getTime(), now.getTime() + min(30), `after ${done}`);
  }
});

Deno.test("a try that would land after closing waits for the next opening", () => {
  const hours = {
    monday: [{ open: "13:00", close: "22:00" }],
    tuesday: [{ open: "12:00", close: "20:00" }],
  };
  const now = cdmx(21, 45); // open now, closed at 22:15
  const r = nextAttemptAt(hours, ZONE, 3, now);
  // Tuesday 12:00 + 30 min.
  assertEquals(r.at.getTime(), cdmx(24 + 12, 30).getTime());
});

Deno.test("no usable hours behave like open: a table is never parked on missing data", () => {
  for (const hours of [null, {}, { monday: [] }, "junk"]) {
    const r = nextAttemptAt(hours, ZONE, 2, cdmx(3));
    assertEquals(r.at.getTime(), cdmx(3).getTime() + min(30), JSON.stringify(hours));
  }
});

Deno.test("the next opening is the nearest one: across days, between shifts, in the place's zone", () => {
  // Today's opening already passed and only Monday has hours → next Monday.
  assertEquals(
    nextAttemptAt(MON_HOURS, ZONE, 2, cdmx(23)).at.getTime(),
    cdmx(23).getTime() + min(158 * 60 + 30),
  );
  // Monday night → Wednesday 09:00 is nearest.
  const twoDays = { monday: [{ open: "13:00", close: "22:00" }], wednesday: [{ open: "09:00", close: "17:00" }] };
  assertEquals(nextAttemptAt(twoDays, ZONE, 2, cdmx(23)).at.getTime(), cdmx(23).getTime() + min(34 * 60 + 30));
  // Between lunch and dinner; a garbage range is skipped, not fatal.
  const split = { monday: [{ open: "08:00", close: "11:00" }, { open: "nope" }, { open: "18:00", close: "23:00" }] };
  assertEquals(nextAttemptAt(split, ZONE, 2, cdmx(12)).at.getTime(), cdmx(18, 30).getTime());
  // Monday 03:00 in Cancún (UTC−5) is 08:00Z; it opens 13:00 local = 18:00Z.
  const cancun = nextAttemptAt(MON_HOURS, "America/Cancun", 2, new Date(Date.UTC(2026, 7, 10, 8, 0)));
  assertEquals(cancun.at.toISOString(), "2026-08-10T18:30:00.000Z");
});

Deno.test("an overnight shift counts as open after midnight", () => {
  const hours = { monday: [{ open: "19:00", close: "02:00" }] };
  const now = cdmx(24, 30); // Tuesday 00:30, Monday's shift still on
  assertEquals(nextAttemptAt(hours, ZONE, 2, now).at.getTime(), now.getTime() + min(30));
});

Deno.test("a held call lands when it is due if the place is open then, else after it opens", () => {
  assertEquals(atOrAfterOpening(MON_HOURS, ZONE, cdmx(15)), { at: cdmx(15), open: "open" });
  assertEquals(atOrAfterOpening(MON_HOURS, ZONE, cdmx(9)), { at: cdmx(13, 30), open: "closed" });
  assertEquals(atOrAfterOpening(null, ZONE, cdmx(9)), { at: cdmx(9), open: "unknown" });
});

// ── The expiry line ────────────────────────────────────────────────────────
// A ticket that never ends is the failure this guards: the guest watches
// Pending until the table's time has passed.

const waiting = (over: Record<string, unknown> = {}) => ({
  state: "pending",
  attempts_state: "scheduled",
  call_attempts: 3,
  reserved_at: cdmx(20).toISOString(),
  ...over,
});

Deno.test("a ticket still waiting 2 hours before the table's time has reached the line", () => {
  assertEquals(pastExpiryLine(waiting(), 120, cdmx(17, 59)), false);
  assertEquals(pastExpiryLine(waiting(), 120, cdmx(18, 1)), true);
  // The lead is the configured number.
  assertEquals(pastExpiryLine(waiting(), 60, cdmx(18, 30)), false);
  assertEquals(pastExpiryLine(waiting(), 60, cdmx(19, 1)), true);
});

Deno.test("the line never ends a call on the line, an offer the guest holds, or a finished ticket", () => {
  const now = cdmx(19);
  assertEquals(pastExpiryLine(waiting({ attempts_state: "running" }), 120, now), false);
  assertEquals(pastExpiryLine(waiting({ attempts_state: "answered" }), 120, now), false);
  assertEquals(pastExpiryLine(waiting({ state: "confirmed" }), 120, now), false);
  assertEquals(pastExpiryLine(waiting({ reserved_at: "not a date" }), 120, now), false);
});

Deno.test("a table asked for inside the lead still gets both immediate tries", () => {
  const now = cdmx(19); // table at 20:00, asked at 19:00
  assertEquals(pastExpiryLine(waiting({ call_attempts: 0 }), 120, now), false);
  assertEquals(pastExpiryLine(waiting({ call_attempts: 1 }), 120, now), false);
  assertEquals(pastExpiryLine(waiting({ call_attempts: 2 }), 120, now), true);
});

// ── A try past the line is never parked (MESITA-5640) ──────────────────────
// Parked, it never rings: the sweep ends the ticket at the line, and until
// then the guest reads Pending with no call coming.

Deno.test("from try 3 on, a try is in time only before the expiry line", () => {
  const table = cdmx(20).toISOString(); // line at 18:00 with a 120 min lead
  assertEquals(tryInTime(cdmx(17, 59), table, 2, 120), true);
  assertEquals(tryInTime(cdmx(18), table, 2, 120), false);
  assertEquals(tryInTime(cdmx(18, 30), table, 2, 120), false);
  // The lead is the configured number; 0 leaves only the table's time.
  assertEquals(tryInTime(cdmx(18, 30), table, 2, 60), true);
  assertEquals(tryInTime(cdmx(19, 59), table, 5, 0), true);
  assertEquals(tryInTime(cdmx(20), table, 5, 0), false);
});

Deno.test("try 2 is bound by the table's time alone", () => {
  const table = cdmx(20).toISOString();
  assertEquals(tryInTime(cdmx(19, 30), table, 1, 120), true);
  assertEquals(tryInTime(cdmx(20), table, 1, 120), false);
  // No table time to compare with: nothing stops the try.
  assertEquals(tryInTime(cdmx(19, 30), null, 3, 120), true);
});

Deno.test("the sweep ends a ticket already parked on a try past the line, whatever the hour", () => {
  // Table at 20:00, line at 18:00. Parked at 09:05 for a try at 18:30: the
  // line is 9 hours away and the ticket ends now.
  const parked = (over: Record<string, unknown> = {}) => ({
    ...waiting({ call_attempts: 2 }),
    next_attempt_at: cdmx(18, 30).toISOString() as string | null,
    ...over,
  });
  assertEquals(pastExpiryLine(parked(), 120, cdmx(9, 5)), false);
  assertEquals(parkedOutOfTime(parked(), 120), true);
  // A try before the line is left to ring.
  assertEquals(parkedOutOfTime(parked({ next_attempt_at: cdmx(13, 30).toISOString() }), 120), false);
  // Never a call on the line, an offer, a finished ticket, try 2, or no time.
  assertEquals(parkedOutOfTime(parked({ attempts_state: "running" }), 120), false);
  assertEquals(parkedOutOfTime(parked({ attempts_state: "answered" }), 120), false);
  assertEquals(parkedOutOfTime(parked({ state: "confirmed" }), 120), false);
  assertEquals(parkedOutOfTime(parked({ call_attempts: 1 }), 120), false);
  assertEquals(parkedOutOfTime(parked({ next_attempt_at: null }), 120), false);
});
