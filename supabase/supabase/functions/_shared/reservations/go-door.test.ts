// MESITA-8275 (abuse): each request from Mesita Go phones a restaurant and
// each code is a paid text. Neither passes without Go's proof, with the door
// closed, or past its limits; an app's own request is never touched.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sendGoCode } from "../consumers/go-code.ts";
import { json } from "../core/http.ts";
import type { OpenRequest } from "../core/request.ts";
import { throughGoDoor } from "./go-door.ts";

const SECRET = "s".repeat(40);
const INPUT = { placeId: "00000000-0000-4000-8000-0000000000aa", requestId: "00000000-0000-4000-8000-0000000000bb" };
const ENV = { GO_SERVER_SECRETS: SECRET, PHONE_HASH_KEY: "phone-hash-key" };

type World = { open?: boolean; refuse?: string; again?: boolean; broken?: boolean };

function world({ open = true, refuse, again, broken }: World = {}) {
  const taken: string[] = [];
  const given: string[] = [];
  const admin = {
    rpc: (_: string, args: { p_key: string }) => {
      if (broken) return Promise.resolve({ data: null, error: { message: "down" } });
      if (args.p_key === refuse) return Promise.resolve({ data: { ok: false, code: "limit", retry_at: "2027-01-03T00:00:00Z" }, error: null });
      taken.push(args.p_key);
      return Promise.resolve({ data: again ? { ok: true, code: "again" } : { ok: true }, error: null });
    },
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "delete"]) c[m] = () => c;
      c.eq = (k: string, v: string) => (table === "app_limit_takes" && k === "key" ? given.push(v) : 0, c);
      c.maybeSingle = () => Promise.resolve({ data: { feature_flags: { go_reservations: open } }, error: null });
      c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok);
      return c;
    },
  } as unknown as SupabaseClient;
  return { admin, taken, given };
}

const from = (headers: Record<string, string>) => new Request("http://x/", { method: "POST", headers });
const GO = { "x-go-secret": SECRET, "x-go-visitor": "203.0.113.7" };

async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  const before = Object.keys(ENV).map((k) => [k, Deno.env.get(k)] as const);
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  const { error, warn } = console;
  console.error = console.warn = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, { error, warn });
    for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

async function ask(w: World, headers: Record<string, string>, bookStatus = 200, input: { placeId: string; requestId: string | null } = INPUT) {
  const { admin, taken, given } = world(w);
  let booked = 0;
  const res = await quietly(() =>
    throughGoDoor(from(headers), admin, input, () => (booked++, Promise.resolve(json({ ok: bookStatus < 400 }, bookStatus)))));
  return { status: res.status, code: (await res.json()).code, booked, taken, given };
}

const DAY = "go_reservations_per_day";
const PLACE = "go_reservations_per_place_day";

Deno.test("an app's request passes untouched, door open or closed", async () => {
  const r = await ask({ open: false }, {});
  assertEquals([r.status, r.booked, r.taken], [200, 1, []]);
});

Deno.test("Go without its proof, or with the door closed, books nothing", async () => {
  const forged = await ask({}, { "x-go-secret": "wrong" });
  assertEquals([forged.status, forged.code, forged.booked], [403, "go_refused", 0]);
  const closed = await ask({ open: false }, GO);
  assertEquals([closed.status, closed.code, closed.booked, closed.taken], [409, "closed", 0, []]);
  assertEquals((await ask({}, GO, 200, { ...INPUT, requestId: null })).booked, 0);
});

Deno.test("a request from Go takes the day's slot and the place's, and keeps them once booked", async () => {
  const r = await ask({}, GO);
  assertEquals([r.status, r.booked, r.taken, r.given], [200, 1, [DAY, PLACE], []]);
});

Deno.test("past either limit nothing is booked, and the day's slot returns", async () => {
  const day = await ask({ refuse: DAY }, GO);
  assertEquals([day.status, day.code, day.booked, day.given], [429, "go_limit", 0, []]);
  const place = await ask({ refuse: PLACE }, GO);
  assertEquals([place.status, place.booked, place.given], [429, 0, [DAY]]);
  assertEquals((await ask({ broken: true }, GO)).booked, 0);
});

Deno.test("a refused booking returns its slots; an unclear one and a repeat do not", async () => {
  assertEquals((await ask({}, GO, 409)).given, [DAY, PLACE]);
  assertEquals((await ask({}, GO, 500)).given, []);
  assertEquals((await ask({ again: true }, GO, 409)).given, []);
});

Deno.test("a code is texted only for Go, door open, with an address under its limit", async () => {
  const send = async (w: World, headers: Record<string, string>, phone: unknown = "+528112345678") => {
    const { admin } = world(w);
    const asked: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (url, init) => (asked.push(`${url} ${init?.body}`), Promise.resolve(new Response("{}", { status: 200 })));
    try {
      const ctx = { env: { url: "https://stub", anonKey: "anon", serviceKey: "service" }, admin } as OpenRequest;
      const res = await quietly(() => sendGoCode(ctx, from(headers), phone));
      return [res.status, asked.length];
    } finally {
      globalThis.fetch = real;
    }
  };
  assertEquals(await send({}, GO), [200, 1]);
  assertEquals(await send({}, {}), [403, 0]);
  assertEquals(await send({}, { ...GO, "x-go-secret": "wrong" }), [403, 0]);
  assertEquals(await send({ open: false }, GO), [409, 0]);
  assertEquals(await send({}, { "x-go-secret": SECRET }), [400, 0]);
  assertEquals(await send({ refuse: "go_codes_per_address_hour" }, GO), [429, 0]);
  assertEquals(await send({ broken: true }, GO), [500, 0]);
  assertEquals(await send({}, GO, "12"), [400, 0]);
});
