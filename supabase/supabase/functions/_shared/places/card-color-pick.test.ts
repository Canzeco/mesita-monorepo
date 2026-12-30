// The card's colour (MESITA-8097). Pinned: the lists the code and the database
// hold are one, or an owner's pick is refused; and a downloaded renderer runs
// only with the hash we know.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { readRenderer } from "../core/image-renderer.ts";
import { nearestCardColor } from "./card-color-pick.ts";
import { CARD_COLORS } from "./card-colors.ts";

const all = (r: number, g: number, b: number) => new Uint8Array(Array.from({ length: 64 }, () => [r, g, b, 255]).flat());

Deno.test("the CHECK holds exactly the eight colours of the code", async () => {
  const sql = await Deno.readTextFile(new URL("../../../migrations/20270212000400_place_card_color.sql", import.meta.url));
  const list = /check \(card_color in \(([^)]*)\)\)/.exec(sql)?.[1] ?? "";
  assertEquals([...list.matchAll(/'(\w+)'/g)].map((m) => m[1]), [...CARD_COLORS]);
});

Deno.test("a photo's main colour names the card's; one with none is grey", () => {
  assertEquals([all(200, 20, 30), all(180, 120, 60), all(20, 160, 60), all(30, 80, 200), all(120, 120, 122), new Uint8Array()].map(nearestCardColor), ["pink", "peach", "green", "blue", "grey", "grey"]);
});

Deno.test("renderer: bytes with another hash never run", async () => {
  const wrong = () => Promise.resolve(new Response("not the renderer"));
  await assertRejects(() => readRenderer("https://x.supabase.co", wrong), Error, "could not be loaded");
});
