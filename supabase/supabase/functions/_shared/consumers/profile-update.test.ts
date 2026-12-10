// MESITA-6597 (money): "Use my Instagram photo" starts one paid Apify read an
// hour, also when the taps arrive in parallel. The fake database below makes
// both requests read the old stamp before either writes, which is the race the
// read-then-write cooldown lost; the conditional update must let one through.

import { assertEquals } from "jsr:@std/assert@1";
import { updateProfile } from "./profile-update.ts";
import type { UserRequest } from "../core/request.ts";

const USER_ID = "00000000-0000-4000-8000-000000000001";

type Row = Record<string, unknown>;

/** A guest with a handle and no photo stamp, behind a stand-in supabase-js
 *  client. Reads of `consumers` wait until `readers` requests have read, so
 *  every request sees the same old stamp. */
function fakeDb(readers: number, opts: { failSave?: boolean; throwSave?: boolean } = {}) {
  const consumer: Row = {
    id: USER_ID,
    code: "1234-5678",
    deleted_at: null,
    first_name: "Ana",
    last_name: "Ruiz",
    avatar_url: null,
    birth_year: 1990,
    social_private: false,
  };
  const ig: Row = {
    instagram_handle: "ana.ruiz",
    instagram_verified_at: "2026-12-01T00:00:00.000Z",
    instagram_handle_shown: null,
    instagram_photo_asked_at: null,
    use_instagram_photo: false,
  };
  let waiting: Array<() => void> = [];
  let read = 0;
  const barrier = () =>
    new Promise<void>((resolve) => {
      read += 1;
      waiting.push(resolve);
      if (read >= readers) {
        for (const r of waiting) r();
        waiting = [];
      }
    });

  const time = (v: unknown) => (typeof v === "string" ? Date.parse(v) : NaN);
  const holds = (f: { col: string; op: string; val: unknown }): boolean => {
    const now = ig[f.col] ?? consumer[f.col] ?? null;
    if (f.op === "is") return now === f.val;
    if (f.op === "lte") return time(now) <= time(f.val);
    if (f.col.endsWith("_at")) return time(now) === time(f.val);
    return now === f.val;
  };

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let patch: Row | null = null;
    const q = {
      select: () => q,
      update: (p: Row) => {
        patch = p;
        return q;
      },
      eq: (col: string, val: unknown) => {
        if (col !== "id" && col !== "consumer_id") filters.push(() => holds({ col, op: "eq", val }));
        else filters.push(() => val === USER_ID);
        return q;
      },
      or: (expr: string) => {
        const parts = expr.split(",").map((p) => {
          const [col, op, ...rest] = p.split(".");
          const raw = rest.join(".");
          return { col, op, val: raw === "null" ? null : raw };
        });
        filters.push(() => parts.some(holds));
        return q;
      },
      maybeSingle: () => q,
      single: () => q,
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => run().then(ok, bad),
    };
    const run = async (): Promise<{ data: unknown; error: null }> => {
      if (table === "consumers" && !patch) {
        if (read < readers) await barrier();
        return { data: { ...consumer, consumer_instagram: { ...ig } }, error: null };
      }
      if (table === "consumer_instagram" && patch) {
        // One statement, evaluated and applied in one step: what Postgres
        // does for a single UPDATE … WHERE under concurrent writers.
        if (!filters.every((f) => f({}))) return { data: [], error: null };
        Object.assign(ig, patch);
        return { data: [{ consumer_id: USER_ID }], error: null };
      }
      throw new Error(`unexpected query on ${table}`);
    };
    return q;
  }

  const admin = {
    from,
    rpc(name: string, args: Record<string, Row>) {
      if (name !== "consumer_write") throw new Error(`unexpected rpc ${name}`);
      if (opts.throwSave) return Promise.reject(new TypeError("network down"));
      if (opts.failSave) return Promise.resolve({ data: null, error: { message: "boom", code: "XX000" } });
      Object.assign(consumer, args.p_consumer);
      Object.assign(ig, args.p_instagram);
      return Promise.resolve({ data: 1, error: null });
    },
  };
  return { admin, ig };
}

/** Counts the Apify runs started (the paid read); nothing leaves the test. */
async function withApifyStub(fn: (runs: () => number) => Promise<void>) {
  const realFetch = globalThis.fetch;
  const hadKey = Deno.env.get("APIFY_KEY");
  let runs = 0;
  globalThis.fetch = ((input: Request | URL | string) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes("apify.com")) throw new Error(`unexpected fetch ${url}`);
    runs += 1;
    return Promise.resolve(new Response("[]", { status: 200 }));
  }) as typeof fetch;
  Deno.env.set("APIFY_KEY", "test-key");
  try {
    await fn(() => runs);
  } finally {
    globalThis.fetch = realFetch;
    if (hadKey === undefined) Deno.env.delete("APIFY_KEY");
    else Deno.env.set("APIFY_KEY", hadKey);
  }
}

const ctxFor = (admin: unknown) =>
  ({ env: { url: "https://x.supabase.co" }, user: { id: USER_ID }, admin }) as unknown as UserRequest;

Deno.test("Use my Instagram photo: two parallel taps start one Apify read; the other waits (429)", async () => {
  await withApifyStub(async (runs) => {
    const { admin, ig } = fakeDb(2);
    const ctx = ctxFor(admin);
    const answers = await Promise.all([
      updateProfile(ctx, { use_instagram_photo: true }),
      updateProfile(ctx, { use_instagram_photo: true }),
    ]);
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(answers.map((a) => a.status).sort(), [200, 429]);
    const refused = await answers.find((a) => a.status === 429)!.json();
    assertEquals(refused.code, "photo_too_soon");
    assertEquals(runs(), 1);
    assertEquals(typeof ig.instagram_photo_asked_at, "string");
  });
});

Deno.test("Use my Instagram photo: a save that fails starts no read and gives the hour back", async () => {
  await withApifyStub(async (runs) => {
    const { admin, ig } = fakeDb(1, { failSave: true });
    const res = await updateProfile(ctxFor(admin), { use_instagram_photo: true });
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(res.status, 500);
    assertEquals(runs(), 0);
    assertEquals(ig.instagram_photo_asked_at, null);
  });
});

Deno.test("Use my Instagram photo: a save that throws starts no read and gives the hour back", async () => {
  await withApifyStub(async (runs) => {
    const { admin, ig } = fakeDb(1, { throwSave: true });
    let threw = false;
    try {
      await updateProfile(ctxFor(admin), { use_instagram_photo: true });
    } catch {
      threw = true;
    }
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(threw, true);
    assertEquals(runs(), 0);
    assertEquals(ig.instagram_photo_asked_at, null);
  });
});
