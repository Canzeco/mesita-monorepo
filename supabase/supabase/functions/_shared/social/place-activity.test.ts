import { assertEquals } from "jsr:@std/assert@1";
import { isActivityKind, isMesitaPlaceId, memberName } from "./place-activity.ts";

Deno.test("only the two kinds, only Mesita place ids (MESITA-2567: no went)", () => {
  assertEquals(["saved", "viewed", "went", "liked"].map(isActivityKind), [true, true, false, false]);
  assertEquals(isMesitaPlaceId("11111111-1111-4111-8111-111111111111"), true);
  assertEquals(isMesitaPlaceId("g:ChIJ123"), false);
});

Deno.test("a Public member is their first name to a place's team", () => {
  assertEquals(memberName({ first_name: " Ana ", birth_year: 1990 }), "Ana");
  assertEquals(memberName({ first_name: null, birth_year: 1990 }), "Guest");
  assertEquals(memberName({ first_name: null }), "Mesita member");
});
