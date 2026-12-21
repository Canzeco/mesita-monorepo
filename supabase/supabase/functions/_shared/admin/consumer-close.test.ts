// MESITA-7377 (auth + data loss): only a super-admin gets through the door;
// an admin closes a history-free guest through THE blessed close; an admin,
// a place owner, the test guest and a closed account are refused before
// anything is closed; unpaid locked credit is warned until confirmed; every
// close writes one operator event.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { requireSuperAdmin } from "../core/auth-super-admin.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { closeGuard } from "../consumers/close-guard.ts";
import { adminCloseConsumer, type AdminConsumerCloseDeps, readAdminConsumerCloseBody } from "./consumer-close.ts";

const GUEST = "11111111-1111-4111-8111-111111111111";

const user = () =>
  ({
    id: GUEST,
    email: "guest@example.com",
    emailLower: "guest@example.com",
    phone: null,
    raw: { app_metadata: { provider: "google", providers: ["google"] } },
  }) as unknown as AuthedUser;

Deno.test("the door: a signed-in guest who is not a super-admin gets 403", async () => {
  const { client } = fakeAdmin({ table: (op) => ({ data: op.table === "super_admins" ? null : [] }) });
  const r = await requireSuperAdmin(client, user());
  assert(!r.ok);
  assertEquals(r.response.status, 403);
});

type World = {
  target?: { deletedAt: string | null; testGuest: boolean } | null;
  admin?: boolean;
  owner?: boolean;
  locked?: { amount_cents: number; currency: string; refund_ids: string[] }[];
  closeFails?: { error: string; status?: number; code?: string };
};

function deps(w: World) {
  const log = { closed: 0, events: [] as { outcome: string; detail: Record<string, unknown> }[] };
  const d: AdminConsumerCloseDeps = {
    readTarget: () =>
      Promise.resolve({
        ok: true,
        value: w.target === null ? null : { deletedAt: null, testGuest: false, emailLower: "g@example.com", ...(w.target ?? {}) },
      }),
    guard: () =>
      closeGuard({
        isSuperAdmin: () => Promise.resolve({ ok: true, value: w.admin === true }),
        managesPlace: () => Promise.resolve({ ok: true, value: w.owner === true }),
      }),
    lockedCredit: () => Promise.resolve(w.locked ?? []),
    close: () => {
      log.closed++;
      return Promise.resolve(w.closeFails ? { ok: false as const, ...w.closeFails } : { ok: true as const, mode: "hard" as const });
    },
    record: (outcome, detail) => {
      log.events.push({ outcome, detail });
      return Promise.resolve();
    },
  };
  return { d, log };
}

const run = (w: World, confirm = false) => {
  const { d, log } = deps(w);
  return adminCloseConsumer({ consumerId: GUEST, confirmUnpaidRefund: confirm }, d).then(async (r) => ({ status: r.status, body: await r.json(), log }));
};

Deno.test("an admin closes a history-free guest: the blessed close runs once and one event is written", async () => {
  const r = await run({});
  assertEquals(r.status, 200);
  assertEquals(r.body, { ok: true, id: GUEST, mode: "hard" });
  assertEquals(r.log.closed, 1);
  assertEquals(r.log.events.length, 1);
  assertEquals(r.log.events[0].outcome, "succeeded");
  assertEquals(r.log.events[0].detail.consumer_id, GUEST);
});

Deno.test("refusals close nothing: is_admin, runs_a_place, test_guest, already closed, unknown", async () => {
  const cases: [World, number, string][] = [
    [{ admin: true }, 409, "is_admin"],
    [{ owner: true }, 409, "runs_a_place"],
    [{ target: { deletedAt: null, testGuest: true } }, 409, "test_guest"],
    [{ target: { deletedAt: "2026-12-01T00:00:00Z", testGuest: false } }, 410, "account_deleted"],
    [{ target: null }, 404, "not_found"],
  ];
  for (const [w, status, code] of cases) {
    const r = await run(w);
    assertEquals([r.status, r.body.code], [status, code]);
    assertEquals(r.log.closed, 0, code);
  }
});

Deno.test("unpaid locked credit is warned with the amounts until the admin confirms", async () => {
  const locked = [{ amount_cents: 5000, currency: "mxn", refund_ids: ["r1"] }];
  const warned = await run({ locked });
  assertEquals([warned.status, warned.body.code, warned.log.closed], [409, "unpaid_refund", 0]);
  assertEquals(warned.body.refund_ids, ["r1"]);
  const confirmed = await run({ locked }, true);
  assertEquals([confirmed.status, confirmed.log.closed], [200, 1]);
});

Deno.test("a plan that cannot end at Stripe refuses with its status and logs a failed event", async () => {
  const r = await run({ closeFails: { error: "stripe down", status: 503, code: "plan_end_failed" } });
  assertEquals([r.status, r.body.code], [503, "plan_end_failed"]);
  assertEquals(r.log.events.map((e) => e.outcome), ["failed"]);
});

Deno.test("the body needs a uuid consumerId; confirm is true only when sent true", () => {
  assertEquals(readAdminConsumerCloseBody({}), null);
  assertEquals(readAdminConsumerCloseBody({ consumerId: "nope" }), null);
  assertEquals(readAdminConsumerCloseBody({ consumerId: GUEST, confirmUnpaidRefund: "yes" }), { consumerId: GUEST, confirmUnpaidRefund: false });
  assertEquals(readAdminConsumerCloseBody({ consumerId: GUEST, confirmUnpaidRefund: true }), { consumerId: GUEST, confirmUnpaidRefund: true });
});
