import assert from "node:assert/strict";
import test from "node:test";
import { closesAtFromPeriods, weeklyHoursFromPeriods } from "./hours.ts";

test("a weekday period becomes that day's open and close", () => {
  assert.deepEqual(
    weeklyHoursFromPeriods([{ open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 30 } }]),
    { monday: [{ open: "09:00", close: "18:30" }] },
  );
});

test("one midnight open with no close means every day", () => {
  const hours = weeklyHoursFromPeriods([{ open: { day: 0, hour: 0, minute: 0 } }]);
  assert.equal(hours?.sunday?.[0].close, "23:59");
  assert.equal(hours?.saturday?.[0].open, "00:00");
});

test("closes_at is today's closing time in the place's zone, p.m. kept", () => {
  const monday = { open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 30 } };
  const mondayNight = new Date("2026-12-08T03:00:00Z");
  assert.equal(closesAtFromPeriods([monday], "America/Mexico_City", mondayNight), "18:30");
  assert.equal(closesAtFromPeriods([monday], "Asia/Tokyo", mondayNight), null);
  assert.equal(closesAtFromPeriods([], "America/Mexico_City", mondayNight), null);
});
