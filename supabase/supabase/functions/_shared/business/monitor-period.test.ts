import { assertEquals } from "jsr:@std/assert@1";
import { periodSince, withinPeriod } from "./monitor-period.ts";

// Money pages' numbers follow this cut, so a wrong week or month start
// misstates what a place earned (MESITA-6728).
Deno.test("periodSince: week and month start on the place's calendar", () => {
  // Wednesday 2026-12-09 03:00 UTC is still Tuesday 2026-12-08 in Mexico City (UTC-6).
  const now = new Date("2026-12-09T03:00:00Z");
  assertEquals(periodSince("week", "America/Mexico_City", now)?.toISOString(), "2026-12-07T06:00:00.000Z");
  assertEquals(periodSince("month", "America/Mexico_City", now)?.toISOString(), "2026-12-01T06:00:00.000Z");
  assertEquals(periodSince("90d", "America/Mexico_City", now)?.toISOString(), "2026-09-10T03:00:00.000Z");
  // MESITA-6861: the rolling windows count back from now, whatever the weekday.
  assertEquals(periodSince("7d", "America/Mexico_City", now)?.toISOString(), "2026-12-02T03:00:00.000Z");
  assertEquals(periodSince("30d", "America/Mexico_City", now)?.toISOString(), "2026-11-09T03:00:00.000Z");
  assertEquals(periodSince("all", "America/Mexico_City", now), null);
  // A Monday is its own week's start.
  assertEquals(periodSince("week", "America/Mexico_City", new Date("2026-12-07T18:00:00Z"))?.toISOString(), "2026-12-07T06:00:00.000Z");
});

Deno.test("withinPeriod: keeps the period's rows and says when it cut", () => {
  const rows = [{ at: "2026-12-08T00:00:00Z" }, { at: "2026-11-01T00:00:00Z" }];
  assertEquals(withinPeriod(rows, new Date("2026-12-01T00:00:00Z")), { rows: [rows[0]], cut: true });
  assertEquals(withinPeriod(rows, null), { rows, cut: false });
});
