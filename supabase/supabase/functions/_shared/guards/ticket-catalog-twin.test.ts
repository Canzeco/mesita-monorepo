// MESITA-5538 — the ticket status catalog has ONE source,
// packages/place-profile/src/lib/ticket-catalog.ts, and a byte-identical copy
// here in _shared/tickets/catalog.ts, written by `deno task sync-shared` (the
// functions cannot import the package: each package is its own install root).
// A copy that drifts is a backend refusing a move the apps still draw, or
// drawing a status the backend no longer writes, so this pins the two equal.
// Same pin as money-twins.test.ts, the other way round: there the source is
// the _shared file.

import { assertEquals } from "jsr:@std/assert@1";

Deno.test("twin: tickets/catalog.ts is byte-identical to packages/place-profile's lib/ticket-catalog.ts", async () => {
  const here = new URL("../tickets/catalog.ts", import.meta.url);
  const there = new URL("../../../../../packages/place-profile/src/lib/ticket-catalog.ts", import.meta.url);
  const [copy, source] = await Promise.all([Deno.readTextFile(here), Deno.readTextFile(there)]);
  assertEquals(
    copy,
    source,
    "_shared/tickets/catalog.ts differs from packages/place-profile/src/lib/ticket-catalog.ts: edit the package's file, then run `deno task sync-shared` from the repo root",
  );
});
