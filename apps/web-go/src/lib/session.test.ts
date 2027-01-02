// Whose table it is rests on this cookie (MESITA-8275): it lasts 24 hours
// from the code at most, and a broken or edited one is nobody.
import { expect, it } from "vitest";
import { accessEnds, SESSION_MS, sessionCookie, sessionFrom } from "./session";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const kept = (until: number) => JSON.stringify({ access: "a", refresh: "r", until, name: "Ana" });
const token = (exp: number) => `x.${btoa(JSON.stringify({ exp }))}.x`;

it("keeps a session for its hours and no longer", () => {
  expect(sessionFrom(kept(NOW + 1000), NOW)?.name).toBe("Ana");
  expect(sessionFrom(kept(NOW), NOW)).toBeNull();
  expect(sessionFrom(kept(NOW + SESSION_MS + 1), NOW)).toBeNull();
  const [, , rules] = sessionCookie({ access: "a", refresh: "r", until: NOW + 90_000, name: "" }, NOW);
  expect(rules).toMatchObject({ httpOnly: true, secure: true, maxAge: 90 });
});

it("reads a broken cookie as nobody", () => {
  for (const raw of [undefined, "", "null", "{}", "{", JSON.stringify({ access: "", refresh: "r", until: NOW + 1 })]) {
    expect(sessionFrom(raw, NOW)).toBeNull();
  }
});

it("renews access before it ends, and when it can't be read", () => {
  expect(accessEnds(token(NOW / 1000 + 600), NOW)).toBe(false);
  expect(accessEnds(token(NOW / 1000 + 30), NOW)).toBe(true);
  expect(accessEnds("garbage", NOW)).toBe(true);
});
