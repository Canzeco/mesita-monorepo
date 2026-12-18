// Write guards: Google's own types are stored primary-first without Table B
// (MESITA-2790); the taxonomy trigger derives the Google categories from them
// (MESITA-2836) and the profiles view the families (MESITA-2834), so nothing
// in code writes google_types or family_keys.

import { assertEquals } from "jsr:@std/assert@1";
import { cleanGoogleTypes, googleTypesPrimaryFirst } from "./google-table-b.ts";
import { pickVocabularyTags } from "../../places/tags.ts";

Deno.test("Google's primary leads google_types, deduped, Table B dropped", () => {
  assertEquals(
    googleTypesPrimaryFirst("night_club", ["bar", "night_club", "point_of_interest", "bar"]),
    ["night_club", "bar"],
  );
});

Deno.test("a Table B primary never leads: the first real type does", () => {
  assertEquals(
    googleTypesPrimaryFirst("establishment", ["point_of_interest", "cafe", "bakery"]),
    ["cafe", "bakery"],
  );
  assertEquals(googleTypesPrimaryFirst(null, ["cafe"]), ["cafe"]);
  assertEquals(cleanGoogleTypes(null), []);
});


Deno.test("Mesita tags: vocabulary only; a missing tags key is a failure, [] is an answer", () => {
  const vocab = new Set(["terraza", "dj"]);
  assertEquals(pickVocabularyTags(["DJ", "made_up", "terraza", "dj"], vocab), ["dj", "terraza"]);
  assertEquals(pickVocabularyTags([], vocab), []);
  assertEquals(pickVocabularyTags(undefined, vocab), null);
});


// MESITA-4581: Create keeps fewer tags than Enrich when Categories says so.
Deno.test("pickVocabularyTags obeys a stage limit; 0 keeps none", () => {
  const vocab = new Set(["dj", "terraza", "brunch"]);
  assertEquals(pickVocabularyTags(["dj", "terraza", "brunch"], vocab, 2), ["dj", "terraza"]);
  assertEquals(pickVocabularyTags(["dj"], vocab, 0), []);
  assertEquals(pickVocabularyTags(undefined, vocab, 0), null);
});
