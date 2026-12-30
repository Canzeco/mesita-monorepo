// MESITA-8077, MESITA-8078: the web sells credits at a place only with the flag
// on AND the place listed. This is the access rule for a door that charges a
// card, so every way of being off is pinned.

import { assertEquals } from "jsr:@std/assert@1";
import { webBuyOnFrom } from "./web-places.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const on = { place_web_buy: true };

Deno.test("web buy: on only with the flag on and the place listed", () => {
  assertEquals(webBuyOnFrom({ feature_flags: on, web_places: [A] }, A), true);
  assertEquals(webBuyOnFrom({ feature_flags: on, web_places: [A.toUpperCase()] }, A), true);
});

Deno.test("web buy: a place that is not listed stays off with the flag on", () => {
  assertEquals(webBuyOnFrom({ feature_flags: on, web_places: [A] }, B), false);
  assertEquals(webBuyOnFrom({ feature_flags: on, web_places: [] }, A), false);
});

Deno.test("web buy: the flag off is the kill switch for a listed place", () => {
  assertEquals(webBuyOnFrom({ feature_flags: {}, web_places: [A] }, A), false);
  assertEquals(webBuyOnFrom({ feature_flags: { place_web_buy: "true" }, web_places: [A] }, A), false);
});

Deno.test("web buy: a missing row or a broken list reads as off", () => {
  assertEquals(webBuyOnFrom(null, A), false);
  assertEquals(webBuyOnFrom({ feature_flags: on }, A), false);
  assertEquals(webBuyOnFrom({ feature_flags: on, web_places: A }, A), false);
  assertEquals(webBuyOnFrom({ feature_flags: on, web_places: [null, 7] }, A), false);
});
