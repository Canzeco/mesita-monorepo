// Limits in the admin console (MESITA-5736): only a super-admin gets in; the
// list answers the seven limits with their hit counts and the newest hits;
// a save lands only on the version the page read, so a stale stamp writes
// nothing; a zero, a negative, a fraction, a number over the ceiling, a
// window, and an unknown key are 400 and write nothing; a change is one
// activity row naming the admin with the old and new number.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl } from "jsr:@std/path@1";
import type { AuthedUser } from "../core/auth.ts";
import { requireSuperAdmin } from "../core/auth-super-admin.ts";
import { LIMIT_KEYS } from "../core/limits.ts";
import { fakeAdmin, type FakeOp } from "../testing/fake-admin.ts";
import { LIMIT_CEILINGS, limitChangeLine, listLimitsForAdmin, readLimitSet, setLimitForAdmin } from "./limits.ts";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STAMP = "2026-12-01T10:00:00.123456+00:00";
const NEWER = "2026-12-05T11:59:00.654321+00:00";
const KEY = "voucher_buys_per_guest_day";

const user = (over: Partial<AuthedUser> = {}) =>
  ({
    id: ADMIN,
    email: "pato@example.com",
    emailLower: "pato@example.com",
    phone: null,
    raw: { user_metadata: { full_name: "Pato Canseco" } },
    ...over,
  }) as unknown as AuthedUser;

// ── the doors ───────────────────────────────────────────────────────────────

Deno.test("a signed-in user who is not a super-admin gets 403", async () => {
  const { client } = fakeAdmin({ table: (op) => ({ data: op.table === "super_admins" ? null : [] }) });
  const r = await requireSuperAdmin(client, user());
  assert(!r.ok);
  assertEquals(r.response.status, 403);
});

Deno.test("both functions open with requireAdminRequest before any work", async () => {
  for (const fn of ["admin-limits-list", "admin-limit-set"]) {
    const src = await Deno.readTextFile(fromFileUrl(new URL(`../../${fn}/index.ts`, import.meta.url)));
    const door = src.indexOf("await requireAdminRequest(req)");
    assert(door > 0, `${fn} has the admin door`);
    assert(door < src.indexOf("ctx.admin"), `${fn} checks the door before it reads`);
  }
});

// ── the list ────────────────────────────────────────────────────────────────

Deno.test("the list answers every limit in order, with its row, ceiling and hit counts, and the newest hits", async () => {
  const counted: FakeOp[] = [];
  const { client } = fakeAdmin({
    table: (op) => {
      if (op.table === "app_limits") {
        return {
          data: [
            { key: KEY, max: 10, window_seconds: 86400, enabled: true, updated_at: STAMP },
            { key: "places_added_per_account_day", max: 3, window_seconds: 86400, enabled: false, updated_at: STAMP },
            { key: "not_a_limit", max: 1, window_seconds: 60, enabled: true, updated_at: STAMP },
          ],
        };
      }
      if (op.table === "app_limit_hits" && op.count) {
        counted.push(op);
        if (op.filters.key !== KEY) return { count: 0 };
        return { count: op.filters["at:gte"] === new Date(NOW - 86_400_000).toISOString() ? 2 : 5 };
      }
      if (op.table === "app_limit_hits") {
        return { data: [{ key: KEY, at: "2026-12-05T11:00:00Z", subject: ADMIN, id: 9 }] };
      }
      return { data: null };
    },
  });
  const res = await listLimitsForAdmin(client, NOW);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.limits.map((l: { key: string }) => l.key), LIMIT_KEYS);
  assertEquals(body.limits[0], {
    key: KEY,
    name: "Voucher purchases per guest, a day",
    max: 10,
    window_seconds: 86400,
    enabled: true,
    updated_at: STAMP,
    ceiling: LIMIT_CEILINGS[KEY],
    hits_24h: 2,
    hits_7d: 5,
  });
  const places = body.limits.find((l: { key: string }) => l.key === "places_added_per_account_day");
  assertEquals([places.enabled, places.hits_24h], [false, 0]);
  const missing = body.limits.find((l: { key: string }) => l.key === "sign_in_codes_per_phone_hour");
  assertEquals([missing.max, missing.enabled, missing.updated_at], [null, null, null]);
  assertEquals(body.hits, [{ key: KEY, at: "2026-12-05T11:00:00Z", subject: ADMIN }]);
  assertEquals(counted.length, LIMIT_KEYS.length * 2);
});

Deno.test("a failed read of the hits is a 500, never a list of zeros", async () => {
  const { client } = fakeAdmin({
    table: (op) => op.table === "app_limit_hits" && op.count ? { error: { message: "boom" } } : { data: [] },
  });
  assertEquals((await listLimitsForAdmin(client, NOW)).status, 500);
});

// ── the body ────────────────────────────────────────────────────────────────

Deno.test("only a whole number from 1 to the key's ceiling, or a switch, on a known key with a stamp, is read", () => {
  const ok = (b: Record<string, unknown>) => readLimitSet({ key: KEY, updated_at: STAMP, ...b }).ok;
  assert(ok({ max: 1 }));
  assert(ok({ max: LIMIT_CEILINGS[KEY] }));
  assert(ok({ enabled: false }));
  assert(ok({ max: 20, enabled: true }));
  assert(!ok({}), "nothing to change");
  assert(!ok({ max: 0 }), "zero");
  assert(!ok({ max: -3 }), "negative");
  assert(!ok({ max: 2.5 }), "fraction");
  assert(!ok({ max: LIMIT_CEILINGS[KEY] + 1 }), "over the ceiling");
  assert(!ok({ max: "20" }), "a string");
  assert(!ok({ max: Number.NaN }), "NaN");
  assert(!ok({ enabled: "yes" }), "not a boolean");
  assert(!ok({ max: 5, window_seconds: 60 }), "the window");
  assert(!ok({ max: 5, extra: 1 }), "an unknown field");
  assert(!readLimitSet({ key: "made_up_limit", updated_at: STAMP, max: 5 }).ok, "unknown key");
  assert(!readLimitSet({ key: KEY, max: 5 }).ok, "no stamp");
  assert(!readLimitSet({ key: KEY, updated_at: "yesterday", max: 5 }).ok, "not a stamp");
});

Deno.test("every limit has a ceiling of at least 1", () => {
  for (const key of LIMIT_KEYS) assert(LIMIT_CEILINGS[key] >= 1, key);
});

// ── the save ────────────────────────────────────────────────────────────────

type Row = { key: string; max: number; window_seconds: number; enabled: boolean; updated_at: string };

/** A one-table app_limits that honours the conditional update like Postgres. */
function limitsDb(row: Row | null) {
  let current = row ? { ...row } : null;
  let tick = 0;
  return fakeAdmin({
    table: (op) => {
      if (op.table === "app_limits" && op.kind === "select") {
        return { data: current && op.filters.key === current.key ? { ...current } : null };
      }
      if (op.table === "app_limits" && op.kind === "update") {
        if (!current || op.filters.key !== current.key || op.filters.updated_at !== current.updated_at) return { data: null };
        current = { ...current, ...(op.payload as Partial<Row>), updated_at: `2026-12-05T12:00:0${++tick}.000000+00:00` };
        return { data: { ...current } };
      }
      if (op.table === "admin_operator_events") return { data: null };
      return { data: null };
    },
  });
}

const row: Row = { key: KEY, max: 10, window_seconds: 86400, enabled: true, updated_at: STAMP };
const writes = (ops: FakeOp[]) => ops.filter((o) => o.kind !== "select");

Deno.test("a save on the version read changes the number and logs the admin, the limit, old and new", async () => {
  const { client, ops } = limitsDb(row);
  const res = await setLimitForAdmin(client, user(), { key: KEY, updated_at: STAMP, max: 20 });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.changed, body.limit.max, body.limit.window_seconds], [true, 20, 86400]);
  assert(body.limit.updated_at !== STAMP, "a new stamp for the next save");
  const update = ops.find((o) => o.table === "app_limits" && o.kind === "update")!;
  assertEquals(update.payload, { max: 20 }, "only the number changes; never the window");
  const logged = ops.filter((o) => o.table === "admin_operator_events");
  assertEquals(logged.length, 1);
  const entry = logged[0].payload as { actor_user_id: string; source: string; detail: Record<string, unknown> };
  assertEquals(entry.actor_user_id, ADMIN);
  assertEquals(entry.source, "admin-limit-set");
  assertEquals(entry.detail.key, KEY);
  assertEquals(entry.detail.admin, "Pato Canseco");
  assertEquals(entry.detail.before, { max: 10, enabled: true });
  assertEquals(entry.detail.after, { max: 20, enabled: true });
  assertEquals(entry.detail.action, "Limit Voucher purchases per guest, a day: 10 → 20, by Pato Canseco");
});

Deno.test("the second of two saves from one read is 409 and writes nothing", async () => {
  const { client, ops } = limitsDb(row);
  const [a, b] = await Promise.all([
    setLimitForAdmin(client, user(), { key: KEY, updated_at: STAMP, max: 20 }),
    setLimitForAdmin(client, user(), { key: KEY, updated_at: STAMP, max: 30 }),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  assertEquals(ops.filter((o) => o.table === "admin_operator_events").length, 1, "one change, one log line");
});

Deno.test("a stale stamp is 409 and writes nothing", async () => {
  const { client, ops } = limitsDb({ ...row, updated_at: NEWER });
  const res = await setLimitForAdmin(client, user(), { key: KEY, updated_at: STAMP, max: 20 });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "config_conflict");
  assertEquals(ops.filter((o) => o.table === "admin_operator_events").length, 0);
});

Deno.test("a stale stamp that changes nothing is still 409", async () => {
  const { client, ops } = limitsDb({ ...row, updated_at: NEWER });
  const res = await setLimitForAdmin(client, user(), { key: KEY, updated_at: STAMP, max: 10 });
  assertEquals(res.status, 409);
  assertEquals(writes(ops), []);
});

Deno.test("a zero, a negative, a fraction, a window and an unknown key are 400 and touch nothing", async () => {
  for (
    const body of [
      { key: KEY, updated_at: STAMP, max: 0 },
      { key: KEY, updated_at: STAMP, max: -1 },
      { key: KEY, updated_at: STAMP, max: 1.5 },
      { key: KEY, updated_at: STAMP, window_seconds: 60 },
      { key: "made_up_limit", updated_at: STAMP, max: 5 },
    ]
  ) {
    const { client, ops } = limitsDb(row);
    const res = await setLimitForAdmin(client, user(), body);
    assertEquals(res.status, 400, JSON.stringify(body));
    assertEquals(ops, [], `${JSON.stringify(body)} reads and writes nothing`);
  }
});

Deno.test("switching off logs on → off; the same values change and log nothing", async () => {
  const off = limitsDb(row);
  const res = await setLimitForAdmin(off.client, user(), { key: KEY, updated_at: STAMP, enabled: false });
  assertEquals((await res.json()).limit.enabled, false);
  const entry = off.ops.find((o) => o.table === "admin_operator_events")!.payload as { detail: { action: string } };
  assertEquals(entry.detail.action, "Limit Voucher purchases per guest, a day: on → off, by Pato Canseco");

  const same = limitsDb(row);
  const r2 = await setLimitForAdmin(same.client, user(), { key: KEY, updated_at: STAMP, max: 10, enabled: true });
  assertEquals(r2.status, 200);
  assertEquals((await r2.json()).changed, false);
  assertEquals(writes(same.ops), []);
});

Deno.test("a key with no row is 404 and writes nothing", async () => {
  const { client, ops } = limitsDb(null);
  assertEquals((await setLimitForAdmin(client, user(), { key: KEY, updated_at: STAMP, max: 5 })).status, 404);
  assertEquals(writes(ops), []);
});

Deno.test("the log names the admin by email when the account has no name", () => {
  const line = limitChangeLine(KEY, { max: 10, enabled: true }, { max: 12, enabled: false }, "pato@example.com");
  assertEquals(line, "Limit Voucher purchases per guest, a day: 10 → 12, on → off, by pato@example.com");
});
