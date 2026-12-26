// Unit test for Rush now (rush.ts availability). No network, no DB, no wall
// clock.
//   deno test supabase/functions/_shared/discovery/rush.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import { AVAILABILITY_FIXTURES } from "./availability.fixtures.ts";
import { availability } from "./rush.ts";

// The TS half of the Timing parity check (MESITA-5250): the same fixtures run
// through discovery_availability in tests/database/catalog_rank_lanes.test.sql.
Deno.test("availability: the shared Timing fixtures (TS half of the TS/SQL parity)", () => {
  for (const f of AVAILABILITY_FIXTURES) {
    const x = availability(f.hours, f.zone, new Date(f.at), f.visits ?? null);
    assertEquals(x === null ? null : Math.round(x * 1e4) / 1e4, f.x, f.name);
  }
});
