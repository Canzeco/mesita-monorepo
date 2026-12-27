// MESITA-8077: the web app opens at a place only with the flag on AND the
// place listed. This is the access rule for a surface that reads a guest's
// credits and pays a bill, so every way of being off is pinned.

import { assertEquals } from "jsr:@std/assert@1";
import { webPayOnFrom } from "./web-places.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const on = { place_web_pay: true };

Deno.test("web pay: on only with the flag on and the place listed", () => {
  assertEquals(webPayOnFrom({ feature_flags: on, web_places: [A] }, A), true);
  assertEquals(webPayOnFrom({ feature_flags: on, web_places: [A.toUpperCase()] }, A), true);
});

Deno.test("web pay: a place that is not listed stays off with the flag on", () => {
  assertEquals(webPayOnFrom({ feature_flags: on, web_places: [A] }, B), false);
  assertEquals(webPayOnFrom({ feature_flags: on, web_places: [] }, A), false);
});

Deno.test("web pay: the flag off is the kill switch for a listed place", () => {
  assertEquals(webPayOnFrom({ feature_flags: {}, web_places: [A] }, A), false);
  assertEquals(webPayOnFrom({ feature_flags: { place_web_pay: "true" }, web_places: [A] }, A), false);
});

Deno.test("web pay: a missing row or a broken list reads as off", () => {
  assertEquals(webPayOnFrom(null, A), false);
  assertEquals(webPayOnFrom({ feature_flags: on }, A), false);
  assertEquals(webPayOnFrom({ feature_flags: on, web_places: A }, A), false);
  assertEquals(webPayOnFrom({ feature_flags: on, web_places: [null, 7] }, A), false);
});
