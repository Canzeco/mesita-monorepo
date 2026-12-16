import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { googleIdGone } from "../integrations/google/google-places.ts";
import { findNewGoogleId, onlySameListing, placeHeldUnderOldId, readByGoogleIds } from "./google-ids.ts";

const PLACE = { name: "Taquería Orinoco", lat: 25.6512, lng: -100.2895, address: "Av. Revolución 221, 64700 Monterrey", phone: "+52 81 1234 5678" };
const twin = (over: Record<string, unknown> = {}) => ({ id: "NEW", ...PLACE, ...over });

Deno.test("a new Google ID is taken only from the one listing that is the same branch", () => {
  assertEquals(onlySameListing(PLACE, [twin()])?.id, "NEW");
  assertEquals(onlySameListing(PLACE, [twin({ phone: "81 1234 5678" })])?.id, "NEW");
  assertEquals(onlySameListing(PLACE, [twin({ phone: null })])?.id, "NEW");
  // Two listings pass: nobody guesses.
  assertEquals(onlySameListing(PLACE, [twin(), twin({ id: "NEW2" })]), null);
  assertEquals(onlySameListing(PLACE, [twin({ name: "Sushi Roll" })]), null);
  assertEquals(onlySameListing(PLACE, [twin({ lat: 25.66 })]), null);
  assertEquals(onlySameListing(PLACE, [twin({ address: "Av. Revolución 500, 64700 Monterrey" })]), null);
  assertEquals(onlySameListing(PLACE, [twin({ phone: "+52 81 0000 0000" })]), null);
  assertEquals(onlySameListing(PLACE, [{ ...twin(), closed: true }]), null);
  // A missing fact is not agreement: a chain's other branch, with no phone.
  const chain = { ...PLACE, name: "Starbucks", phone: null };
  assertEquals(onlySameListing({ ...chain, address: null }, [twin({ ...chain })]), null);
  // The street's own number is not the door's.
  assertEquals(
    onlySameListing({ ...chain, address: "C. 5 de Mayo 20, Centro" }, [twin({ ...chain, address: "C. 5 de Mayo 75, Centro" })]),
    null,
  );
  assertEquals(onlySameListing({ ...chain, name: "La Casa" }, [twin({ ...chain, name: "Casa de Toño" })]), null);
});

Deno.test("only Google's word about the Place ID reads as a lost ID", () => {
  assertEquals(googleIdGone(404, ""), true);
  assertEquals(googleIdGone(400, "The Place ID is no longer valid. Please refresh cached Place IDs"), true);
  assertEquals(googleIdGone(400, "API key not valid. Please pass a valid API key."), false);
  assertEquals(googleIdGone(403, "PERMISSION_DENIED"), false);
  assertEquals(googleIdGone(500, ""), false);
});

// A database that answers what each table holds, and Google's two reads.
type Calls = { rpc: Record<string, unknown>[]; flags: Record<string, unknown>[] };
function fakeAdmin(tables: Record<string, unknown[]>, outcome = "changed"): { admin: SupabaseClient; calls: Calls } {
  const calls: Calls = { rpc: [], flags: [] };
  const query = (table: string) => {
    const eqs: [string, unknown][] = [];
    const rows = () =>
      (tables[table] ?? []).filter((r) =>
        eqs.every(([c, v]) => {
          const [t, k] = c.includes(".") ? c.split(".") : [null, c];
          const row = r as Record<string, Record<string, unknown>>;
          const stored = t ? row[t][k] : row[k];
          return Array.isArray(v) ? v.includes(stored) : stored === v;
        })
      );
    // deno-lint-ignore no-explicit-any
    const q: any = {
      eq: (c: string, v: unknown) => (eqs.push([c, v]), q),
      in: (c: string, v: unknown) => (eqs.push([c, v]), q),
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok),
    };
    for (const m of ["select", "not", "gte", "lte", "limit", "order"]) q[m] = () => q;
    return q;
  };
  const admin = {
    from: query,
    rpc: (fn: string, args: Record<string, unknown>) => {
      (fn === "place_google_check_write" ? calls.flags : calls.rpc).push(args);
      return Promise.resolve({ data: { outcome }, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

async function withGoogle<T>(answer: (url: string) => { status: number; body: unknown }, run: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    const a = answer(String(url));
    return Promise.resolve(new Response(JSON.stringify(a.body), { status: a.status }));
  }) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

const listing = (id: string) => ({
  id,
  displayName: { text: PLACE.name },
  formattedAddress: PLACE.address,
  location: { latitude: PLACE.lat, longitude: PLACE.lng },
  internationalPhoneNumber: PLACE.phone,
});

Deno.test("a lost ID: one match changes it, none is flagged, and a Google failure decides nothing", async () => {
  const place = { id: "p1", googlePlaceId: "OLD", facts: PLACE };
  const one = fakeAdmin({});
  assertEquals(await withGoogle(() => ({ status: 200, body: { places: [listing("NEW")] } }), () => findNewGoogleId(one.admin, place, "k")), { id: "NEW" });
  assertEquals(one.calls.rpc, [{ p_place_id: "p1", p_old_id: "OLD", p_new_id: "NEW", p_source: "search" }]);

  const none = fakeAdmin({});
  assertEquals(await withGoogle(() => ({ status: 200, body: { places: [] } }), () => findNewGoogleId(none.admin, place, "k")), { id: null });
  assertEquals([none.calls.rpc.length, none.calls.flags[0].p_problem], [0, "gone"]);

  const down = fakeAdmin({});
  const r = await withGoogle(() => ({ status: 500, body: {} }), () => findNewGoogleId(down.admin, place, "k"));
  assertEquals("error" in r, true);
  assertEquals([down.calls.rpc.length, down.calls.flags.length], [0, 0]);
});

const stored = {
  id: "p1", slug: "orinoco", name: PLACE.name, status: "active", lat: PLACE.lat, lng: PLACE.lng, address: PLACE.address, phone: PLACE.phone,
  place_google: { google_place_id: "OLD", google_name: PLACE.name },
};

Deno.test("adding a listing at a held place: two live listings stay two places; a dead ID means the same place", async () => {
  const live = fakeAdmin({ places: [stored] });
  assertEquals(
    await withGoogle(() => ({ status: 200, body: { id: "OLD" } }), () => placeHeldUnderOldId(live.admin, twin(), "k")),
    null,
  );
  assertEquals(live.calls.rpc.length, 0);

  const dead = fakeAdmin({ places: [stored], place_google_ids: [{ google_place_id: "NEW", place_id: "p1" }] });
  const held = await withGoogle(() => ({ status: 404, body: {} }), () => placeHeldUnderOldId(dead.admin, twin(), "k"));
  assertEquals((held as { id: string }).id, "p1");
  assertEquals(dead.calls.rpc[0].p_new_id, "NEW");

  // Google did not answer: nobody adds or charges.
  const down = fakeAdmin({ places: [stored] });
  assertEquals(await withGoogle(() => ({ status: 500, body: {} }), () => placeHeldUnderOldId(down.admin, twin(), "k")), "unknown");
  assertEquals(down.calls.rpc.length, 0);
});

Deno.test("a place is found by an ID it no longer has, and only once when both are asked", async () => {
  const { admin } = fakeAdmin({ place_google_ids: [{ google_place_id: "OLD", place_id: "p1" }] });
  const row = { id: "p1", google_place_id: "NEW" };
  const read = (column: string, values: string[]) =>
    Promise.resolve({ data: values.includes(column === "id" ? row.id : row.google_place_id) ? [row] : [], error: null });
  assertEquals((await readByGoogleIds(admin, ["OLD"], read)).data, [{ id: "p1", google_place_id: "OLD" }]);
  assertEquals((await readByGoogleIds(admin, ["OLD", "NEW"], read)).data, [row]);
});
