// Peak (MESITA-5287): the TS half of the fixture list the SQL twin
// (discovery_peak, catalog_rank_lanes.test.sql) also asserts.
//   deno test supabase/functions/_shared/peak-hours.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import { PEAK_FIXTURES } from "./peak-hours.fixtures.ts";
import { PEAK_FAMILY_PROFILES, peakFit } from "./peak-hours.ts";
import { CATALOG_FAMILY_FACTS } from "./discovery-surface.ts";

Deno.test("peakFit: the shared fixtures", () => {
  for (const f of PEAK_FIXTURES) {
    const x = peakFit(f.peakHours, f.families, f.zone, new Date(f.at));
    assertEquals(x === null ? null : Math.round(x * 1e4) / 1e4, f.x, f.name);
  }
});

Deno.test("every Peak family profile is a real family with 24 hours", () => {
  const known = new Set(CATALOG_FAMILY_FACTS.map((f) => f.key));
  for (const [key, row] of Object.entries(PEAK_FAMILY_PROFILES)) {
    assertEquals(known.has(key), true, key);
    assertEquals(row.length, 24, key);
  }
});
