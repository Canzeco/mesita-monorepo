import { assertEquals } from "jsr:@std/assert@1";
import { likesByPlace, readRecentLikers, withLikes } from "./place-likers.ts";

const NOW = new Date("2026-11-29T12:00:00Z");
const row = (place: string, over: Record<string, unknown> = {}) => ({
  place_id: place,
  avatar_url: null,
  sex: "female",
  birth_year: 1990,
  total: 5,
  ...over,
});

Deno.test("likesByPlace: the SQL's order, three faces, photo else initials, age and sex", () => {
  const m = likesByPlace([
    row("a", { avatar_url: "https://x/1.jpg" }),
    row("a", { sex: "male" }),
    row("a"),
    row("a"),
    row("b", { total: 1, avatar_url: "  " }),
  ], NOW);
  assertEquals(m.get("a")!.total, 5);
  assertEquals(m.get("a")!.faces.length, 3);
  assertEquals(m.get("a")!.faces[0], { avatarUrl: "https://x/1.jpg", sex: "female", age: 36, initials: null });
  assertEquals(m.get("a")!.faces[1], { avatarUrl: null, sex: "male", age: 36, initials: null });
  assertEquals(m.get("b")!.faces[0].avatarUrl, null);
});

Deno.test("likesByPlace: no id ever leaves, and no name but the lead's first name", () => {
  const m = likesByPlace([
    row("a", { consumer_id: "u1", first_name: " Ana ", initials: "ar", last_name: "Ruiz" }),
    row("a", { consumer_id: "u2", first_name: "Beto", initials: "B" }),
  ], NOW);
  const likes = m.get("a")!;
  assertEquals(Object.keys(likes).sort(), ["faces", "lead", "total"]);
  assertEquals(likes.lead, { name: "Ana" });
  assertEquals(likes.faces.map((f) => Object.keys(f).sort()), [
    ["age", "avatarUrl", "initials", "sex"],
    ["age", "avatarUrl", "initials", "sex"],
  ]);
  assertEquals(likes.faces.map((f) => f.initials), ["AR", "B"]);
  assertEquals(JSON.stringify(likes).includes("Beto"), false);
});

Deno.test("likesByPlace: a lead with no first name is no lead", () => {
  assertEquals(likesByPlace([row("a", { first_name: "  " })], NOW).get("a")!.lead, null);
  assertEquals(likesByPlace([row("a")], NOW).get("a")!.lead, null);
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
