// Data-loss test (MESITA-5966): a storageOnly reset purges every stored file,
// so it must refuse unless the wipe already finished. Fake client, no network.
//   deno test supabase/functions/_shared/admin/reset-database.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { resetDatabase } from "./reset-database.ts";

const ACTOR = { id: "u-admin", email: "ops@example.com" };

type Row = Record<string, unknown>;

// Tables as arrays of rows; from(t) answers the filters the check uses.
function fakeClient(
  tables: Record<string, Row[]>,
  opts: { failTable?: string } = {},
) {
  const calls = { wipe: 0, remove: 0, list: 0 };
  const history: Row[] = [];
  let objects = [{ bucket_id: "place-images", name: "images/a.jpg" }];
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let head = false;
    let limit = Infinity;
    const q = {
      insert(row: Row) {
        if (table === "admin_reset_history") history.push(row);
        return Promise.resolve({ error: null });
      },
      select(_cols: string, o?: { count?: string; head?: boolean }) {
        head = !!o?.head;
        return q;
      },
      eq(col: string, v: unknown) {
        filters.push((r) => r[col] === v);
        return q;
      },
      in(col: string, vs: unknown[]) {
        filters.push((r) => vs.includes(r[col]));
        return q;
      },
      order() {
        return q;
      },
      limit(n: number) {
        limit = n;
        return q;
      },
      then(resolve: (v: unknown) => void) {
        if (opts.failTable === table) {
          return resolve({
            data: null,
            count: null,
            error: { message: "relation does not exist" },
          });
        }
        const rows = (tables[table] ?? []).filter((r) =>
          filters.every((f) => f(r))
        );
        resolve({
          data: head ? null : rows.slice(0, limit),
          count: rows.length,
          error: null,
        });
      },
    };
    return q;
  };
  const client = {
    from,
    rpc(fn: string) {
      if (fn === "admin_reset_database") {
        calls.wipe++;
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      if (fn === "admin_reset_storage_count") {
        return Promise.resolve({ data: objects.length, error: null });
      }
      calls.list++;
      return Promise.resolve({ data: objects, error: null });
    },
    storage: {
      from() {
        return {
          remove(paths: string[]) {
            calls.remove++;
            const gone = objects.filter((o) => paths.includes(o.name));
            objects = objects.filter((o) => !paths.includes(o.name));
            return Promise.resolve({ data: gone, error: null });
          },
        };
      },
    },
  };
  return {
    client: client as unknown as SupabaseClient,
    calls,
    history,
    objects: () => objects,
  };
}

Deno.test("storageOnly: live places still use the files → 409, nothing purged, no wipe", async () => {
  const { client, calls, objects } = fakeClient({
    places: [{ id: "p1" }],
    place_media_assets: [{ id: "m1" }],
  });
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  const body = await res.json();
  assertEquals(res.status, 409);
  assertEquals(body.code, "reset_refused");
  assertEquals(body.result.refused, ["rows_left"]);
  assertEquals(calls, { wipe: 0, remove: 0, list: 0 });
  assertEquals(objects().length, 1);
});

Deno.test("storageOnly: open live money refuses with the SQL function's reasons", async () => {
  const { client, calls } = fakeClient({
    wallet_payments: [{ id: "w1", status: "open", livemode: true }],
    place_payment_accounts: [{
      id: "a1",
      stripe_account_id: "acct_live",
      livemode: true,
    }],
  });
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  const body = await res.json();
  assertEquals(res.status, 409);
  assertEquals(body.result.refused, ["open_money", "livemode", "rows_left"]);
  assertEquals(body.result.open_money, [{
    table: "wallet_payments",
    id: "w1",
    status: "open",
  }]);
  assertEquals(body.result.livemode_rows, [
    { table: "place_payment_accounts", id: "acct_live" },
    { table: "wallet_payments", id: "w1" },
  ]);
  assertEquals(calls.remove, 0);
});

Deno.test("storageOnly: test-mode money left after a wipe still refuses (rows left)", async () => {
  const { client, calls } = fakeClient({
    wallet_entries: [{ id: "e1", livemode: false }],
  });
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).result.rows_left, [{
    table: "wallet_entries",
    count: 1,
  }]);
  assertEquals(calls.remove, 0);
});

Deno.test("storageOnly: a consumer (avatar owner) created after the wipe refuses, nothing purged", async () => {
  const { client, calls, objects } = fakeClient({ consumers: [{ id: "c1" }] });
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).result.rows_left, [{
    table: "consumers",
    count: 1,
  }]);
  assertEquals(calls, { wipe: 0, remove: 0, list: 0 });
  assertEquals(objects().length, 1);
});

Deno.test("storageOnly: a failed read fails closed (500), nothing purged", async () => {
  const { client, calls } = fakeClient({}, { failTable: "places" });
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  assertEquals(res.status, 500);
  assertEquals(calls.remove, 0);
});

Deno.test("storageOnly: after a finished wipe the purge continues, without re-wiping", async () => {
  const { client, calls, objects } = fakeClient({});
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  const body = await res.json();
  assertEquals(res.status, 200);
  assertEquals(body.result.storage_done, true);
  assertEquals(calls.wipe, 0);
  assertEquals(objects().length, 0);
});

Deno.test("full reset still wipes first and then purges", async () => {
  const { client, calls, history } = fakeClient({ places: [{ id: "p1" }] });
  const res = await resetDatabase(client, { storageOnly: false, actor: ACTOR });
  assertEquals(res.status, 200);
  assertEquals(calls.wipe, 1);
  assertEquals(calls.remove, 1);
  // MESITA-6173: the wipe is attributed to who ran it.
  assertEquals(history.length, 1);
  assertEquals(history[0].actor_user_id, "u-admin");
  assertEquals(history[0].actor_email, "ops@example.com");
  assertEquals(history[0].storage_only, false);
});

Deno.test("a refused reset leaves no history row", async () => {
  const { client, history } = fakeClient({ places: [{ id: "p1" }] });
  const res = await resetDatabase(client, { storageOnly: true, actor: ACTOR });
  assertEquals(res.status, 409);
  assertEquals(history.length, 0);
});
