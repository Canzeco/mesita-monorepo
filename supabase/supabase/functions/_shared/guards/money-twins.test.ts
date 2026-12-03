// MESITA-3302 — money-state.ts and money-codes.ts have ONE source here and a
// byte-identical copy in packages/place-profile/src/, written by
// `deno task sync-shared` (the package cannot import _shared: each package is
// its own install root). A copy that drifts is a client naming a code or a
// rule the server no longer has, so this pins the two equal.

import { assertEquals } from "jsr:@std/assert@1";

// Each twin's source, relative to _shared/; the package copy keeps the bare name.
const TWINS = ["wallet/money-state.ts", "wallet/money-codes.ts", "bills/bill-offer.ts"] as const;

for (const path of TWINS) {
  const name = path.split("/").pop()!;
  Deno.test(`twin: ${name} is byte-identical in packages/place-profile`, async () => {
    const here = new URL(`../${path}`, import.meta.url);
    const there = new URL(`../../../../../packages/place-profile/src/${name}`, import.meta.url);
    const [a, b] = await Promise.all([Deno.readTextFile(here), Deno.readTextFile(there)]);
    assertEquals(a, b, `${name} differs between _shared and packages/place-profile/src: run \`deno task sync-shared\` from the repo root`);
  });
}
