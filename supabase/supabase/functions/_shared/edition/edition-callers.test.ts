// MESITA-6908: the Edition checks run on hand edits and nowhere else. A photo
// or a text Mesita fetches by itself (Create, Enrich, Fast Update, Deep
// Update, the Instagram DM check) is never sent to the check.
//
// A string scan, the idiom of ef-caller-acl.test.ts: the only modules that
// import the check are the hand-edit doors below, and the only module that
// imports OpenAI's moderation client is the check itself (and the settings
// that name its categories). A new caller fails here until it is a hand edit
// and is added by name.

import { assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl, join, relative } from "jsr:@std/path@1";

const FUNCTIONS = fromFileUrl(new URL("../../", import.meta.url));

function* sources(dir: string): Generator<string> {
  for (const e of Deno.readDirSync(dir)) {
    const p = join(dir, e.name);
    if (e.isDirectory) yield* sources(p);
    else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")) yield p;
  }
}

function importers(target: RegExp): string[] {
  const out: string[] = [];
  for (const file of sources(FUNCTIONS)) {
    const code = Deno.readTextFileSync(file).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    if (target.test(code)) out.push(relative(FUNCTIONS, file).replaceAll("\\", "/"));
  }
  return out.sort();
}

/** The hand-edit doors: a place's photo upload, a place's profile save, a
 *  guest's profile save, the guest's own "Use my Instagram photo" and a
 *  person's own Business face (MESITA-7576). */
const HAND_EDIT_DOORS = [
  "_shared/business/business-profile.ts",
  // MESITA-8041: a place's notification to its card holders.
  "_shared/business/place-notices.ts",
  "_shared/consumers/profile-update.ts",
  "_shared/places/business-photo-store.ts",
  "_shared/places/place-update-apply.ts",
  "_shared/social/instagram-photo-store.ts",
];

Deno.test("only the hand-edit doors import the Edition check", () => {
  assertEquals(importers(/from\s+["'][^"']*edition\/check\.ts["']/), HAND_EDIT_DOORS);
});

Deno.test("only the Edition check calls OpenAI's moderation", () => {
  assertEquals(importers(/from\s+["'][^"']*openai\/moderation\.ts["']/), [
    "_shared/admin/config-section-edition.ts",
    "_shared/edition/check.ts",
    "_shared/edition/edition-config.ts",
  ]);
});

Deno.test("no Create, Enrich or Updation module reaches the check", () => {
  // The paths Mesita writes a place by itself. None imports a hand-edit door
  // that would run the check on a fetched photo or text.
  const automatic = [...sources(join(FUNCTIONS, "_shared", "enrich"))]
    .map((f) => relative(FUNCTIONS, f).replaceAll("\\", "/"))
    .concat([
      "_shared/places/create-place.ts",
      "_shared/places/create-door-profile.ts",
      "_shared/places/store-place-images.ts",
      "_shared/places/reviews-update.ts",
    ]);
  const reaches = /from\s+["'][^"']*(edition\/check|business-photo-store|place-update-apply|openai\/moderation)\.ts["']/;
  const offenders = automatic.filter((rel) => reaches.test(Deno.readTextFileSync(join(FUNCTIONS, rel))));
  assertEquals(offenders, []);
});

Deno.test("the Instagram DM check's automatic copy passes no Edition deps, so it is not checked", () => {
  const src = Deno.readTextFileSync(join(FUNCTIONS, "_shared/social/instagram-dm-proof.ts"));
  assertEquals(/edition/.test(src), false);
});
