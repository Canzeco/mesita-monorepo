import { assertEquals } from "jsr:@std/assert@1";
import { levelPatch, socialLevel, socialLock } from "./social-level.ts";

const NOW = new Date("2026-11-24T12:00:00Z");
const open = { social_private: false };

Deno.test("minors and guests with no year are private whatever they chose (MESITA-4850)", () => {
  assertEquals(socialLevel({ ...open, birth_year: 2010 }, NOW), "private");
  // 2008 may still be 17 today: the year alone does not prove 18.
  assertEquals(socialLevel({ ...open, birth_year: 2008 }, NOW), "private");
  assertEquals(socialLevel({ ...open, birth_year: null }, NOW), "private");
  assertEquals(socialLevel({ ...open, birth_year: 2007 }, NOW), "public");
  assertEquals([socialLock(2010, NOW), socialLock(null, NOW), socialLock(2007, NOW)], ["minor", "no_birth_year", null]);
});

Deno.test("an adult's level", () => {
  assertEquals(socialLevel({ ...open, birth_year: 1990, social_private: true }, NOW), "private");
  assertEquals(socialLevel({ ...open, birth_year: 1990 }, NOW), "public");
  assertEquals(levelPatch("private"), { social_private: true });
  assertEquals(levelPatch("public"), { social_private: false });
});
