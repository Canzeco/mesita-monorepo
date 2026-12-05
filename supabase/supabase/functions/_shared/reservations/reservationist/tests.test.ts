import { assertEquals } from "jsr:@std/assert@1";
import { FLEET_TESTS, testName, UNREAD_CALL_NOTES } from "./tests.ts";
import { unreadCallNote } from "../reservation-call-outcome.ts";

Deno.test("fleet tests: the already-noted call carries the engine's own note after an unread call", () => {
  const t = FLEET_TESTS.find((x) => x.label === "asks if the table is already noted");
  const v = t?.variables ?? {};
  assertEquals(v.venue_notes, UNREAD_CALL_NOTES);
  assertEquals(
    UNREAD_CALL_NOTES,
    unreadCallNote({
      placeName: String(v.venue_name),
      guestName: String(v.guest_name),
      referenceCode: String(v.reference_code),
      partySize: Number(v.party_size),
      dateEs: String(v.reservation_date),
      timeEs: String(v.reservation_time),
      specialRequests: "",
      runId: String(v.run_id),
      placeNotes: "",
    }),
  );
});

Deno.test("fleet tests: unique names, and every one has a scenario and a condition", () => {
  const names = FLEET_TESTS.map(testName);
  assertEquals(new Set(names).size, names.length);
  for (const t of FLEET_TESTS) {
    assertEquals(t.scenario.trim().length > 0, true, testName(t));
    assertEquals(t.conditions.length > 0, true, testName(t));
  }
});
