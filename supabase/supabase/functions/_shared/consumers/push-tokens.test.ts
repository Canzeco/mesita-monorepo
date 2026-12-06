// MESITA-5987: a device belongs to the guest signed in on it. Registering
// drops every other guest's row with the same install or the same token, so a
// signed-out or expired guest's pushes stop reaching the phone.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { savePushToken } from "./push-tokens.ts";

type Row = { consumer_id: string; install_id: string; token: string; locale?: string | null };

/** consumer_push_tokens in memory: the delete chain (.neq/.eq) and the upsert
 *  on (consumer_id, install_id) savePushToken uses. */
function fakeAdmin(rows: Row[], opts: { deleteError?: string } = {}): SupabaseClient {
  return {
    from(table: string) {
      if (table !== "consumer_push_tokens") throw new Error(`unexpected table ${table}`);
      return {
        delete() {
          const filters: ((r: Row) => boolean)[] = [];
          const chain = {
            neq(col: keyof Row, value: string) {
              filters.push((r) => r[col] !== value);
              return chain;
            },
            eq(col: keyof Row, value: string) {
              filters.push((r) => r[col] === value);
              return chain;
            },
            then(resolve: (v: unknown) => void) {
              if (opts.deleteError) return resolve({ data: null, error: { message: opts.deleteError } });
              for (let i = rows.length - 1; i >= 0; i--) {
                if (filters.every((f) => f(rows[i]))) rows.splice(i, 1);
              }
              resolve({ data: null, error: null });
            },
          };
          return chain;
        },
        upsert(row: Row) {
          const at = rows.findIndex((r) => r.consumer_id === row.consumer_id && r.install_id === row.install_id);
          if (at >= 0) rows[at] = { ...rows[at], ...row };
          else rows.push({ ...row });
          return Promise.resolve({ data: null, error: null });
        },
      };
    },
  } as unknown as SupabaseClient;
}

const pick = (rows: Row[]) =>
  rows.map(({ consumer_id, install_id, token }) => ({ consumer_id, install_id, token }))
    .sort((a, b) => a.consumer_id.localeCompare(b.consumer_id));

Deno.test("savePushToken: the signed-out guest's row on this install goes", async () => {
  const rows: Row[] = [{ consumer_id: "ana", install_id: "phone-1", token: "tok-1" }];
  const { error } = await savePushToken(fakeAdmin(rows), "ben", "phone-1", "tok-1");
  assertEquals(error, null);
  assertEquals(pick(rows), [{ consumer_id: "ben", install_id: "phone-1", token: "tok-1" }]);
});

Deno.test("savePushToken: the same token under another install id goes too (a reinstall)", async () => {
  const rows: Row[] = [{ consumer_id: "ana", install_id: "old-install", token: "tok-1" }];
  await savePushToken(fakeAdmin(rows), "ben", "new-install", "tok-1");
  assertEquals(pick(rows), [{ consumer_id: "ben", install_id: "new-install", token: "tok-1" }]);
});

Deno.test("savePushToken: the guest's own other devices and other guests' phones stay", async () => {
  const rows: Row[] = [
    { consumer_id: "ben", install_id: "tablet", token: "tok-tab" },
    { consumer_id: "cara", install_id: "phone-9", token: "tok-9" },
  ];
  await savePushToken(fakeAdmin(rows), "ben", "phone-1", "tok-1");
  assertEquals(pick(rows), [
    { consumer_id: "ben", install_id: "tablet", token: "tok-tab" },
    { consumer_id: "ben", install_id: "phone-1", token: "tok-1" },
    { consumer_id: "cara", install_id: "phone-9", token: "tok-9" },
  ].sort((a, b) => a.consumer_id.localeCompare(b.consumer_id)));
});

Deno.test("savePushToken: two registers racing on one install are settled by the next one", async () => {
  const rows: Row[] = [];
  const admin = fakeAdmin(rows);
  // Both clean before either writes, so both rows can land. A phone holds
  // one session, so the race needs a sign-out mid-flight; the app registers
  // again on every start, and that register leaves the device's guest alone.
  await Promise.all([
    savePushToken(admin, "ana", "phone-1", "tok-1"),
    savePushToken(admin, "ben", "phone-1", "tok-1"),
  ]);
  await savePushToken(admin, "ben", "phone-1", "tok-1");
  assertEquals(pick(rows), [{ consumer_id: "ben", install_id: "phone-1", token: "tok-1" }]);
});

Deno.test("savePushToken: a failed cleanup answers its error and writes nothing", async () => {
  const rows: Row[] = [{ consumer_id: "ana", install_id: "phone-1", token: "tok-1" }];
  const { error } = await savePushToken(fakeAdmin(rows, { deleteError: "boom" }), "ben", "phone-1", "tok-1");
  assertEquals(error?.message, "boom");
  assertEquals(pick(rows), [{ consumer_id: "ana", install_id: "phone-1", token: "tok-1" }]);
});
