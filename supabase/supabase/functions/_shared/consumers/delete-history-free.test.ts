import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { validateConsumerPatch } from "./consumer-doc-patch.ts";
import {
  accountDeletedResponse,
  consumerHasTransactionHistory,
  deleteConsumerAccount,
  HISTORY,
  isDeletedConsumer,
  KEPT,
  NULLED,
  PERSONAL,
  SCRUBBED,
} from "./delete-history-free.ts";

Deno.test("validateConsumerPatch: accepts deleted_at ISO or null", () => {
  assert(validateConsumerPatch({ deleted_at: "2026-08-25T02:00:00.000Z" }).ok);
  assert(validateConsumerPatch({ deleted_at: null }).ok);
  assert(!validateConsumerPatch({ deleted_at: 1 }).ok);
});

/** A guest with no Mesita One: nothing to end at Stripe. */
const NO_PLAN = { endPlan: () => Promise.resolve({ ok: true as const, ended: [] }) };

function fakeHistoryAdmin(opts: {
  reservations: number;
  /** Rows per other history table. */
  rows?: Record<string, number>;
  readError?: string;
  patches?: Record<string, unknown>[];
  /** Every `table.column` deleted. */
  cleared?: string[];
  removed?: string[];
  updateError?: string;
  deleteUserError?: string;
  /** Auth updateUserById calls, in order; a call listed in authFail returns an error. */
  authCalls?: Record<string, unknown>[];
  authFail?: (attrs: Record<string, unknown>) => boolean;
  identitiesDeleted?: string[];
}): SupabaseClient {
  const auth = {
    admin: {
      updateUserById: (_id: string, attrs: Record<string, unknown>) => {
        opts.authCalls?.push(attrs);
        return Promise.resolve({
          data: { user: {} },
          error: opts.authFail?.(attrs) ? { message: "auth down" } : null,
        });
      },
      deleteUser: () =>
        Promise.resolve({
          data: { user: {} },
          error: opts.deleteUserError ? { message: opts.deleteUserError } : null,
        }),
    },
  };
  const done = (error: { message: string } | null = null) => Promise.resolve({ data: null, error });
  return {
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "consumer_write") {
        opts.patches?.push(args.p_consumer as Record<string, unknown>);
        return Promise.resolve({ data: 1, error: opts.updateError ? { message: opts.updateError } : null });
      }
      if (fn === "consumer_auth_identities_delete") {
        opts.identitiesDeleted?.push(args.p_user as string);
        return Promise.resolve({ data: 1, error: null });
      }
      throw new Error(`unexpected rpc ${fn}`);
    },
    from(table: string) {
      const known = [HISTORY, PERSONAL, NULLED, SCRUBBED].some((list) => list.some(([t]) => t === table));
      if (!known) throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: () =>
            table === "consumer_stripe_customers"
              ? Promise.resolve({ data: [], error: null })
              : Promise.resolve(
                opts.readError === table
                  ? { count: null, error: { message: "down" } }
                  : { count: table === "reservations" ? opts.reservations : (opts.rows?.[table] ?? 0), error: null },
              ),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: () => {
            opts.patches?.push(patch);
            return done();
          },
        }),
        delete: () => ({
          eq: (column: string) => {
            opts.cleared?.push(`${table}.${column}`);
            return done();
          },
        }),
      };
    },
    storage: {
      from: () => ({
        list: (prefix: string) => Promise.resolve({ data: [{ name: `${prefix}.jpg` }], error: null }),
        remove: (paths: string[]) => {
          opts.removed?.push(...paths);
          return Promise.resolve({ error: null });
        },
      }),
    },
    auth,
  } as unknown as SupabaseClient;
}

Deno.test("consumerHasTransactionHistory: reservations count as history", async () => {
  const res = await consumerHasTransactionHistory(
    fakeHistoryAdmin({ reservations: 1 }),
    "c1",
  );
  assert(res.ok);
  assertEquals(res.hasHistory, true);
});

Deno.test("consumerHasTransactionHistory: empty tickets is history-free", async () => {
  const res = await consumerHasTransactionHistory(
    fakeHistoryAdmin({ reservations: 0 }),
    "c1",
  );
  assert(res.ok);
  assertEquals(res.hasHistory, false);
});

Deno.test("deleteConsumerAccount: history-free hard-deletes auth", async () => {
  const res = await deleteConsumerAccount(
    fakeHistoryAdmin({ reservations: 0 }),
    "c1",
    NO_PLAN,
  );
  assert(res.ok);
  assertEquals(res.mode, "hard");
});

Deno.test("deleteConsumerAccount: history soft-deletes and never calls auth.deleteUser", async () => {
  let deleted = false;
  const admin = fakeHistoryAdmin({ reservations: 1 });
  (admin as unknown as { auth: { admin: { deleteUser: () => Promise<unknown> } } })
    .auth.admin.deleteUser =
    () => {
      deleted = true;
      return Promise.resolve({ data: { user: {} }, error: null });
    };
  const res = await deleteConsumerAccount(admin, "c1", NO_PLAN);
  assert(res.ok);
  assertEquals(res.mode, "soft");
  assertEquals(deleted, false);
});

Deno.test("isDeletedConsumer: only a non-empty deleted_at is closed", () => {
  assertEquals(isDeletedConsumer(null), false);
  assertEquals(isDeletedConsumer({ deleted_at: null }), false);
  assertEquals(isDeletedConsumer({ deleted_at: "" }), false);
  assertEquals(isDeletedConsumer({ deleted_at: "2026-08-25T02:45:00.000Z" }), true);
});

Deno.test("accountDeletedResponse: 410 with account_deleted", async () => {
  const res = accountDeletedResponse();
  assertEquals(res.status, 410);
  const body = await res.json();
  assertEquals(body.code, "account_deleted");
  assertEquals(body.ok, false);
});

Deno.test("consumer-account-delete never wipes tickets", async () => {
  const src = await Deno.readTextFile(
    new URL("../../consumer-account-delete/index.ts", import.meta.url),
  );
  assert(src.includes("deleteConsumerAccount"));
  assert(!src.includes("writeTicket"));
});

Deno.test("every money table alone makes a close soft (MESITA-4921)", async () => {
  for (const [table] of HISTORY.filter(([t]) => t !== "reservations")) {
    const res = await deleteConsumerAccount(fakeHistoryAdmin({ reservations: 0, rows: { [table]: 1 } }), "c1", NO_PLAN);
    assert(res.ok, table);
    assertEquals(res.mode, "soft", table);
  }
});

Deno.test("a history read that fails deletes nothing", async () => {
  const patches: Record<string, unknown>[] = [];
  const removed: string[] = [];
  const admin = fakeHistoryAdmin({ reservations: 0, readError: "wallet_entries", patches, removed });
  (admin as unknown as { auth: { admin: { deleteUser: () => never } } }).auth.admin.deleteUser = () => {
    throw new Error("deleted on an unread table");
  };
  const res = await deleteConsumerAccount(admin, "c1", NO_PLAN);
  assertEquals(res.ok, false);
  assertEquals(patches, []);
  assertEquals(removed, []);
});

Deno.test("a soft close clears the person, their personal rows, their sign-in and their photos", async () => {
  const patches: Record<string, unknown>[] = [];
  const cleared: string[] = [];
  const removed: string[] = [];
  const authCalls: Record<string, unknown>[] = [];
  const identitiesDeleted: string[] = [];
  const res = await deleteConsumerAccount(
    fakeHistoryAdmin({ reservations: 1, patches, cleared, removed, authCalls, identitiesDeleted }),
    "c1",
    NO_PLAN,
  );
  assert(res.ok);
  for (const k of ["first_name", "last_name", "sex", "birthday", "birth_year", "avatar_url", "phone"]) {
    assertEquals(patches[0][k], null, k);
  }
  assert(!("full_name" in patches[0]), "full_name follows the name columns in the database");
  // The name and phone each booking copied (MESITA-6169).
  assert(patches.some((p) => p.guest_first_name === null && p.guest_last_name === null && p.consumer_phone === null));
  assert(patches.some((p) => p.name === "Guest" && p.contact === null), "verification requests");
  // Every personal table, but the Stripe mapping (deleted with its customer).
  assertEquals(
    cleared,
    PERSONAL.filter(([t]) => t !== "consumer_stripe_customers").map(([t, c]) => `${t}.${c}`),
  );
  // What they liked and opened, kept after Social left (MESITA-8234), still goes.
  for (const t of ["place_activity.consumer_id", "place_events.consumer_id", "social_blocks.consumer_id", "social_blocks.blocked_id"]) {
    assert(cleared.includes(t), t);
  }
  assertEquals(identitiesDeleted, ["c1"]);
  assertEquals(authCalls.length, 1);
  assertEquals(authCalls[0].phone, "");
  assertEquals(authCalls[0].user_metadata, {});
  assertEquals(removed, ["c1/c1.jpg"]);
});

Deno.test("a close that cannot free the phone is not a success (MESITA-6169)", async () => {
  const authCalls: Record<string, unknown>[] = [];
  const res = await deleteConsumerAccount(
    fakeHistoryAdmin({ reservations: 1, authCalls, authFail: (a) => a.phone === "" }),
    "c1",
    NO_PLAN,
  );
  assertEquals(res.ok, false);
  assertEquals(authCalls.length, 2, "the whole update, then the phone alone");
  assertEquals(authCalls[1], { phone: "" });
});

Deno.test("a whole auth update that fails is retried phone first, then the rest (MESITA-6169)", async () => {
  const authCalls: Record<string, unknown>[] = [];
  const res = await deleteConsumerAccount(
    fakeHistoryAdmin({ reservations: 1, authCalls, authFail: (a) => "ban_duration" in a && "phone" in a }),
    "c1",
    NO_PLAN,
  );
  assert(res.ok);
  assertEquals(authCalls.length, 3);
  assertEquals(authCalls[1], { phone: "" });
  assertEquals(authCalls[2].phone, undefined);
  assertEquals(authCalls[2].user_metadata, {});
});

Deno.test("a hard close deletes the guest's Stripe customers before the user (MESITA-6169)", async () => {
  const order: string[] = [];
  const admin = fakeHistoryAdmin({ reservations: 0 });
  const base = admin.from.bind(admin);
  (admin as unknown as { from: (t: string) => unknown }).from = (table: string) => {
    if (table !== "consumer_stripe_customers") return base(table);
    return {
      select: () => ({
        eq: () => Promise.resolve({ data: [{ livemode: false, stripe_customer: "cus_1" }], error: null }),
      }),
      delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: null }) }) }),
    };
  };
  (admin as unknown as { auth: { admin: { deleteUser: () => Promise<unknown> } } }).auth.admin.deleteUser = () => {
    order.push("user deleted");
    return Promise.resolve({ data: { user: {} }, error: null });
  };
  const res = await deleteConsumerAccount(admin, "c1", {
    ...NO_PLAN,
    stripeFor: () => (method: string, path: string) => {
      order.push(`${method} ${path}`);
      return Promise.resolve({});
    },
  } as never);
  assert(res.ok);
  assertEquals(order, ["DELETE customers/cus_1", "user deleted"]);
});

// MESITA-6169: every foreign key to consumers or auth.users is classified. The
// pgTAP test reads the live catalog; this pins its list to the one above.
Deno.test("every foreign key to consumers or auth.users is classified, here and in pgTAP", async () => {
  const classified = [
    ...[HISTORY, PERSONAL, SCRUBBED, NULLED].flatMap((list) => list.map(([t, c]) => `${t}.${c}`)),
    ...Object.keys(KEPT),
  ].sort();
  assertEquals(new Set(classified).size, classified.length, "a foreign key is in one class only");
  const sql = await Deno.readTextFile(
    new URL("../../../tests/database/consumer_fk_classification.test.sql", import.meta.url),
  );
  const inSql = [...sql.matchAll(/^\s+'([a-z_]+\.[a-z_]+)',?$/gm)].map((m) => m[1]).sort();
  assertEquals(inSql, classified);
});

Deno.test("a Mesita One that cannot be ended closes nothing (MESITA-5976)", async () => {
  for (const reservations of [0, 1]) {
    const patches: Record<string, unknown>[] = [];
    const removed: string[] = [];
    let deleted = false;
    const admin = fakeHistoryAdmin({ reservations, patches, removed });
    (admin as unknown as { auth: { admin: { deleteUser: () => Promise<unknown> } } }).auth.admin.deleteUser = () => {
      deleted = true;
      return Promise.resolve({ data: { user: {} }, error: null });
    };
    const res = await deleteConsumerAccount(admin, "c1", {
      endPlan: () =>
        Promise.resolve({ ok: false as const, status: 502 as const, code: "plan_cancel_failed", error: "stripe down" }),
    });
    assertEquals(res, { ok: false, error: "stripe down", status: 502, code: "plan_cancel_failed" });
    assertEquals(patches, []);
    assertEquals(removed, []);
    assertEquals(deleted, false);
  }
});

Deno.test("Mesita One ends before the account closes (MESITA-5976)", async () => {
  const order: string[] = [];
  const patches: Record<string, unknown>[] = [];
  const admin = fakeHistoryAdmin({ reservations: 1, patches });
  const res = await deleteConsumerAccount(admin, "c1", {
    endPlan: () => {
      order.push(`plan ended, ${patches.length} writes`);
      return Promise.resolve({ ok: true as const, ended: ["sub_1"] });
    },
  });
  assert(res.ok);
  assertEquals(order, ["plan ended, 0 writes"]);
  assert(patches.length > 0);
});
