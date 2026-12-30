// A door opens only on the server's plain yes (MESITA-8182): a refusal, a
// lost answer or a strange value must never open a page that takes money.
import { afterEach, expect, it, vi } from "vitest";
import { openDoors } from "./doors";

const answer = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

afterEach(() => vi.unstubAllGlobals());

it("opens only the doors the server says are open", async () => {
  answer(200, { ok: true, doors: { premier: true, vouchers: false, gifts: "true", add: 1, reservations: null } });
  expect([...(await openDoors())]).toEqual(["premier"]);
});

it("opens none when the server refuses, breaks or does not answer", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  answer(500, { ok: false, doors: { premier: true } });
  expect((await openDoors()).size).toBe(0);
  answer(200, null);
  expect((await openDoors()).size).toBe(0);
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("lost"))));
  expect((await openDoors()).size).toBe(0);
});
