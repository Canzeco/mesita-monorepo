import { assertEquals } from "jsr:@std/assert@1";
import { type FeedCursor, openCursor, sealCursor } from "./activity-cursor.ts";

const cursor: FeedCursor = {
  at: "2026-12-01T10:00:00.123456+00:00",
  consumerId: "c",
  placeId: "p",
  kind: "saved",
  n: 40,
  viewer: "anonymous",
  scope: "",
};
const who = { viewer: "anonymous", scope: "" };

Deno.test("a sealed cursor opens for its own walk and shows nothing readable", async () => {
  const token = await sealCursor("k", cursor);
  assertEquals(await openCursor("k", token, who), cursor);
  assertEquals(token.includes("2026"), false);
});

Deno.test("an edited, foreign or other-key cursor does not open", async () => {
  const token = await sealCursor("k", cursor);
  const flipped = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
  assertEquals(await openCursor("k", flipped, who), null);
  assertEquals(await openCursor("other", token, who), null);
  assertEquals(await openCursor("k", token, { viewer: "someone", scope: "" }), null);
  assertEquals(await openCursor("k", token, { viewer: "anonymous", scope: "place" }), null);
  assertEquals(await openCursor("k", "more", who), null);
  assertEquals(await openCursor("k", "2026-12-01T10:00:00Z", who), null);
});
