// The dropped-upload sweep deletes storage objects: these pin that it never
// takes a photo the place still shows, nor one uploaded within the day
// (MESITA-6030).
//   deno test supabase/functions/_shared/places/business-photo-sweep.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import { referencedNames, SWEEP_MIN_AGE_MS, sweepableNames } from "./business-photo-sweep.ts";

const NOW = 1_800_000_000_000;
const OLD = NOW - SWEEP_MIN_AGE_MS - 1;
const FRESH = NOW - 60_000;
const id = "0b6f8c1e-1111-4222-8333-944455556666";
const old = `${OLD}-${id}.jpg`;
const kept = `${OLD}-aaaaaaaa-1111-4222-8333-944455556666.png`;
const fresh = `${FRESH}-${id}.webp`;

Deno.test("sweepableNames: an old unreferenced upload goes with its sizes", () => {
  const names = [old, `${old}@160.webp`, `${old}@640.webp`, kept, `${kept}@160.webp`];
  assertEquals(sweepableNames(names, new Set([kept]), NOW), [old, `${old}@160.webp`, `${old}@640.webp`]);
});

Deno.test("sweepableNames: a photo uploaded within the day stays, saved or not", () => {
  assertEquals(sweepableNames([fresh, `${fresh}@160.webp`], new Set(), NOW), []);
});

Deno.test("sweepableNames: a name that is not an upload's is never touched", () => {
  assertEquals(sweepableNames(["cover.jpg", "notes.txt", "123-x.gif", "x.jpg@160.webp"], new Set(), NOW), []);
});

Deno.test("sweepableNames: a size whose original is already gone goes too", () => {
  assertEquals(sweepableNames([`${old}@1280.webp`], new Set(), NOW), [`${old}@1280.webp`]);
});

Deno.test("referencedNames: gallery and picture URLs under the place's prefix, sizes keep their original", () => {
  const prefix = "https://x.supabase.co/storage/v1/object/public/place-images/business/p/";
  const refs = referencedNames(
    [`${prefix}${kept}`, `${prefix}${old}@640.webp`, "https://lh3.googleusercontent.com/a.jpg", null, 7],
    prefix,
  );
  assertEquals([...refs].sort(), [kept, old, `${old}@640.webp`].sort());
  assertEquals(sweepableNames([old, kept], refs, NOW), []);
});
