// The window deploy-watch reads and the issues it does not file twice (MESITA-7667). A gap in
// either is an outage nobody is told about, or the same outage filed again every run.
import { assert, assertEquals } from "@std/assert";
import { alreadyKnown, slices, windowStart } from "./deploy-watch.ts";

const end = new Date("2026-12-22T12:00:00Z");
const iso = (d: Date) => d.toISOString();

Deno.test("deploy-watch reads from the last successful run, never under 90 minutes, never over 24 hours", () => {
  assertEquals(iso(windowStart(end, null)), "2026-12-22T10:30:00.000Z", "no known run: the least window");
  assertEquals(iso(windowStart(end, "not a date")), "2026-12-22T10:30:00.000Z");
  assertEquals(iso(windowStart(end, "2026-12-22T11:45:00Z")), "2026-12-22T10:30:00.000Z", "a run 15 minutes ago still reads 90");
  assertEquals(iso(windowStart(end, "2026-12-22T02:30:00Z")), "2026-12-22T02:15:00.000Z", "a 9.5 hour gap is read whole, with the overlap");
  assertEquals(iso(windowStart(end, "2026-12-19T00:00:00Z")), "2026-12-21T12:00:00.000Z", "a long silence stops at 24 hours");
  assertEquals(iso(windowStart(end, "2026-12-23T00:00:00Z")), "2026-12-22T10:30:00.000Z", "a run dated after now cannot shrink the window");
});

Deno.test("deploy-watch slices a window into spans that cover it once, in order", () => {
  const s = slices(new Date("2026-12-22T02:15:00Z"), end);
  assertEquals(s.map(([a, b]) => [iso(a), iso(b)]), [
    ["2026-12-22T02:15:00.000Z", "2026-12-22T08:15:00.000Z"],
    ["2026-12-22T08:15:00.000Z", "2026-12-22T12:00:00.000Z"],
  ]);
  assertEquals(slices(windowStart(end, null), end).length, 1);
  assertEquals(slices(new Date("2026-12-21T12:00:00Z"), end).length, 4);
  assertEquals(slices(end, end), []);
});

Deno.test("deploy-watch files a finding once: not while its issue is open, not for errors older than its close", () => {
  const f = { fingerprint: "42703 column a.b does not exist", last: "2026-12-22 09:00:00.123" };
  const body = `**42703**\n\nfingerprint: ${f.fingerprint}\nseen: 3`;
  assert(!alreadyKnown(f, []));
  assert(alreadyKnown(f, [{ body, state: "OPEN" }]));
  assert(alreadyKnown(f, [{ body, state: "CLOSED", closedAt: "2026-12-22T10:00:00Z" }]), "closed after the last error: old news");
  assert(!alreadyKnown(f, [{ body, state: "CLOSED", closedAt: "2026-12-22T08:00:00Z" }]), "seen again after the close: a new outage");
  assert(!alreadyKnown(f, [{ body: `fingerprint: ${f.fingerprint} and more`, state: "OPEN" }]), "another fingerprint that starts the same");
  assert(!alreadyKnown(f, [{ body, state: "CLOSED", closedAt: null }]));
});
