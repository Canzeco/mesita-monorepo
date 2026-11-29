import { assertEquals } from "jsr:@std/assert@1";
import { likesByPlace, readRecentLikers, withLikes } from "./place-likers.ts";

const NOW = new Date("2026-11-29T12:00:00Z");
const row = (place: string, over: Record<string, unknown> = {}) => ({
  place_id: place,
  avatar_url: null,
  sex: "female",
  birth_year: 1990,
  guest_class: "regular",
  total: 5,
  ...over,
});

Deno.test("likesByPlace: newest first, three faces, photo else age and sex", () => {
  const m = likesByPlace([
    row("a", { avatar_url: "https://x/1.jpg" }),
    row("a", { sex: "male", guest_class: "vip" }),
    row("a"),
    row("a"),
    row("b", { total: 1, avatar_url: "  " }),
  ], NOW);
  assertEquals(m.get("a")!.total, 5);
  assertEquals(m.get("a")!.faces.length, 3);
  assertEquals(m.get("a")!.faces[0], { avatarUrl: "https://x/1.jpg", sex: "female", age: 36, guestClass: "regular" });
  assertEquals(m.get("a")!.faces[1], { avatarUrl: null, sex: "male", age: 36, guestClass: "vip" });
  assertEquals(m.get("b")!.faces[0].avatarUrl, null);
});

Deno.test("likesByPlace: no id or name ever leaves", () => {
  const m = likesByPlace([row("a", { consumer_id: "u1", first_name: "Ana" })], NOW);
  assertEquals(Object.keys(m.get("a")!.faces[0]).sort(), ["age", "avatarUrl", "guestClass", "sex"]);
});

Deno.test("likesByPlace: a total under the faces is the faces", () => {
  assertEquals(likesByPlace([row("a", { total: null })], NOW).get("a")!.total, 1);
});

Deno.test("readRecentLikers: a failed read is null, and withLikes ships likes null", async () => {
  const failing = { rpc: () => Promise.resolve({ data: null, error: { message: "boom" } }) };
  const orig = console.error;
  console.error = () => {};
  try {
    const likes = await readRecentLikers(failing, ["a"]);
    assertEquals(likes, null);
    assertEquals(withLikes([{ id: "a" }], likes), [{ id: "a", likes: null }]);
  } finally {
    console.error = orig;
  }
});

Deno.test("readRecentLikers: no ids, no read", async () => {
  let called = false;
  const admin = { rpc: () => { called = true; return Promise.resolve({ data: [], error: null }); } };
  assertEquals((await readRecentLikers(admin, []))?.size, 0);
  assertEquals(called, false);
});
