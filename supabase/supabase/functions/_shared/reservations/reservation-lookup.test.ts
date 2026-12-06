// MESITA-6236: the agent's lookup by 8-digit code is a privacy gate. The guest
// whose number matches the ticket hears all of it; anyone else (the stranger)
// hears only the place, the date and the state, never the name, notes, party
// size or time.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { lookupTickets } from "./reservation-lookup.ts";

const row = (reservedAt: string, phone: string) => ({
  reference_code: "12345678",
  reserved_at: reservedAt,
  party_size: 6,
  state: "confirmed",
  notes: "allergic to peanuts",
  is_test: false,
  place_id: "p1",
  guest_first_name: "Ana",
  guest_last_name: "Lopez",
  consumer: { full_name: "Ana Lopez", first_name: "Ana", last_name: "Lopez", phone },
});

function fakeAdmin(rows: unknown[]) {
  const admin = {
    from(table: string) {
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        limit: () => q,
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
          Promise.resolve({
            data: table === "reservations" ? rows : [{ id: "p1", name: "La Casa", timezone: "America/Mexico_City" }],
            error: null,
          }).then(ok, bad),
      };
      return q;
    },
  };
  return admin as unknown as SupabaseClient;
}

const STRANGER_KEYS = ["date_es", "is_test", "place_name", "reference_code", "state"];

Deno.test("a caller whose number is not the guest's hears only the place, the date and the state (MESITA-6236)", async () => {
  const out = await lookupTickets(fakeAdmin([row("2030-05-01T02:00:00.000Z", "+5215512345678")]), "12345678", "+5215599999999");
  assertEquals(out.length, 1);
  assertEquals(Object.keys(out[0]).sort(), STRANGER_KEYS);
  assertEquals(out[0].place_name, "La Casa");
  assertEquals(out[0].state, "confirmed");
  const said = JSON.stringify(out);
  for (const secret of ["Ana", "Lopez", "peanuts", "party_size", "time_es", "guest_name", "notes"]) {
    assert(!said.includes(secret), `a stranger heard ${secret}`);
  }
});

Deno.test("a caller with no number is a stranger too (MESITA-6236)", async () => {
  const out = await lookupTickets(fakeAdmin([row("2030-05-01T02:00:00.000Z", "+5215512345678")]), "12345678", null);
  assertEquals(Object.keys(out[0]).sort(), STRANGER_KEYS);
});

Deno.test("the guest whose number matches hears the whole ticket (MESITA-6236)", async () => {
  const out = await lookupTickets(fakeAdmin([row("2030-05-01T02:00:00.000Z", "+5215512345678")]), "12345678", "+5215512345678");
  const t = out[0] as Record<string, unknown>;
  assertEquals(t.guest_name, "Ana Lopez");
  assertEquals(t.party_size, 6);
  assertEquals(t.notes, "allergic to peanuts");
  assert("time_es" in t);
});

Deno.test("the gate is per ticket: a stranger's ticket stays cut while the caller's own is whole, newest first (MESITA-6236)", async () => {
  const mine = row("2030-05-01T02:00:00.000Z", "+5215512345678");
  const theirs = row("2030-06-01T02:00:00.000Z", "+5215500000000");
  const out = await lookupTickets(fakeAdmin([mine, theirs]), "12345678", "+5215512345678");
  assertEquals(out.length, 2);
  assertEquals(Object.keys(out[0]).sort(), STRANGER_KEYS);
  assert("notes" in out[1]);
});
