// MESITA-6914: a guest lists, adds, renames and removes only their own saved
// addresses; another guest's rows are never read or touched, whatever id
// the body names, and a ninth address is refused.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { saveAddress, SAVED_ADDRESSES_MAX } from "./saved-addresses.ts";

type Row = { id: string; consumer_id: string; address_kind: string; address_line: string; lat: number; lng: number; created_at: string };

/** consumer_saved_addresses in memory: the eq filters, insert, update, delete. */
function fakeAdmin(rows: Row[]): SupabaseClient {
  let n = 0;
  return {
    from(table: string) {
      if (table !== "consumer_saved_addresses") throw new Error(`unexpected table ${table}`);
      const filtered = (kind: "select" | "update" | "delete", patch?: Partial<Row>) => {
        const filters: ((r: Row) => boolean)[] = [];
        const chain = {
          eq(col: keyof Row, value: string) {
            filters.push((r) => r[col] === value);
            return chain;
          },
          order() {
            return chain;
          },
          limit() {
            return chain;
          },
          then(resolve: (v: unknown) => void) {
            const hit = rows.filter((r) => filters.every((f) => f(r)));
            if (kind === "delete") for (const r of hit) rows.splice(rows.indexOf(r), 1);
            if (kind === "update") for (const r of hit) Object.assign(r, patch);
            resolve({ data: kind === "select" ? hit.map((r) => ({ ...r })) : null, error: null });
          },
        };
        return chain;
      };
      return {
        select: () => filtered("select"),
        delete: () => filtered("delete"),
        update: (patch: Partial<Row>) => filtered("update", patch),
        insert(row: Omit<Row, "id" | "created_at">) {
          rows.push({ ...row, id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, created_at: String(n) });
          return Promise.resolve({ data: null, error: null });
        },
      };
    },
  } as unknown as SupabaseClient;
}

const BEN_ROW = "11111111-1111-4111-8111-111111111111";
const seed = (): Row[] => [
  { id: BEN_ROW, consumer_id: "ben", address_kind: "home", address_line: "Ben's home", lat: 25.6, lng: -100.3, created_at: "0" },
];
const ctx = (rows: Row[], consumerId: string) => ({ admin: fakeAdmin(rows), consumerId, fn: "test" });
const body = async (res: Response) => await res.json();

Deno.test("add: the row is the caller's, and the answer lists only theirs", async () => {
  const rows = seed();
  const res = await saveAddress(ctx(rows, "ana"), { op: "add", kind: "work", line: "Calzada del Valle 400", lat: 25.65, lng: -100.36 });
  assertEquals(res.status, 200);
  const out = await body(res);
  assertEquals(out.addresses.map((a: { line: string }) => a.line), ["Calzada del Valle 400"]);
  assertEquals(rows.filter((r) => r.consumer_id === "ana").length, 1);
  assertEquals(rows.find((r) => r.id === BEN_ROW)?.address_line, "Ben's home");
});

Deno.test("remove and rename never touch another guest's row", async () => {
  const rows = seed();
  await saveAddress(ctx(rows, "ana"), { op: "remove", id: BEN_ROW });
  await saveAddress(ctx(rows, "ana"), { op: "rename", id: BEN_ROW, kind: "hotel" });
  assertEquals(rows, seed());
});

Deno.test("remove and rename work on the caller's own row", async () => {
  const rows = seed();
  await saveAddress(ctx(rows, "ben"), { op: "rename", id: BEN_ROW, kind: "hotel" });
  assertEquals(rows[0].address_kind, "hotel");
  await saveAddress(ctx(rows, "ben"), { op: "remove", id: BEN_ROW });
  assertEquals(rows.length, 0);
});

Deno.test("a ninth address is 409 full and writes nothing", async () => {
  const rows: Row[] = [];
  for (let i = 0; i < SAVED_ADDRESSES_MAX; i++) {
    await saveAddress(ctx(rows, "ana"), { op: "add", kind: "other", line: `Street ${i}`, lat: 25, lng: -100 });
  }
  const res = await saveAddress(ctx(rows, "ana"), { op: "add", kind: "other", line: "One more", lat: 25, lng: -100 });
  assertEquals(res.status, 409);
  assertEquals((await body(res)).code, "full");
  assertEquals(rows.length, SAVED_ADDRESSES_MAX);
});

Deno.test("a bad kind, point or op is a 400", async () => {
  const rows = seed();
  assertEquals((await saveAddress(ctx(rows, "ana"), { op: "add", kind: "castle", line: "x", lat: 1, lng: 1 })).status, 400);
  assertEquals((await saveAddress(ctx(rows, "ana"), { op: "add", kind: "home", line: "x", lat: 91, lng: 1 })).status, 400);
  assertEquals((await saveAddress(ctx(rows, "ana"), { op: "wipe" })).status, 400);
  assertEquals(rows, seed());
});
