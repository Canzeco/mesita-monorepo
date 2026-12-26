// Partners in the admin console (MESITA-5726): only a super-admin gets in;
// the list folds partners, codes and commissions into per-currency totals in
// minor units; a deactivated code answers not_found at the check and frees
// the partner to make a new one; a deactivate logs one ledger row naming the
// admin and the code; twice (or twice at once) is harmless; an unknown id is
// a 404.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl } from "jsr:@std/path@1";
import type { AuthedUser } from "../core/auth.ts";
import { requireSuperAdmin } from "../core/auth-super-admin.ts";
import {
  fakeAdmin,
  type FakeOp,
  type FakeResult,
} from "../testing/fake-admin.ts";
import { checkPartnerCode } from "./code.ts";
import {
  deactivatePartnerCode,
  foldPartners,
  listPartnersForAdmin,
  totalsByCurrency,
} from "./admin.ts";
import {
  inRenewalGrace,
  PARTNER_CODE_RENEWAL_GRACE_MS,
  partnerCodeStatus,
  renewedExpiry,
} from "./code-life.ts";
import type { ReferralBook } from "./commission-ledger.ts";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PAYER = "11111111-1111-4111-8111-111111111111";
const PARTNER = "22222222-2222-4222-8222-222222222222";
const PARTNER_ACCOUNT = "33333333-3333-4333-8333-333333333333";
const CODE_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_CODE_ID = "55555555-5555-4555-8555-555555555555";

const user = (over: Partial<AuthedUser> = {}) =>
  ({
    id: PAYER,
    email: "guest@example.com",
    emailLower: "guest@example.com",
    phone: null,
    raw: { app_metadata: { provider: "google", providers: ["google"] } },
    ...over,
  }) as unknown as AuthedUser;

// ── the door ────────────────────────────────────────────────────────────────

Deno.test("a signed-in guest who is not a super-admin gets 403", async () => {
  const { client } = fakeAdmin({
    table: (op) => ({ data: op.table === "super_admins" ? null : [] }),
  });
  const r = await requireSuperAdmin(client, user());
  assert(!r.ok);
  assertEquals(r.response.status, 403);
});

Deno.test("a super-admin gets in", async () => {
  const { client } = fakeAdmin({
    table: (op) => ({
      data: op.table === "super_admins"
        ? { email: "guest@example.com", user_id: PAYER }
        : null,
    }),
  });
  assertEquals(await requireSuperAdmin(client, user()), { ok: true });
});

Deno.test("both functions open with requireAdminRequest before any work", async () => {
  for (const fn of ["admin-partners-list", "admin-partner-code-deactivate"]) {
    const src = await Deno.readTextFile(
      fromFileUrl(new URL(`../../${fn}/index.ts`, import.meta.url)),
    );
    const door = src.indexOf("await requireAdminRequest(req)");
    assert(door > 0, `${fn} has the admin door`);
    assert(
      door < src.indexOf("ctx.admin"),
      `${fn} checks the door before it reads`,
    );
  }
});

// ── the list ────────────────────────────────────────────────────────────────

type CommissionRow = Parameters<typeof foldPartners>[2][number];
const NO_MONEY: ReferralBook = { commissions: new Map(), totals: new Map(), payouts: new Map(), bankReady: new Set(), bankAdded: new Set() };
let nextCommission = 0;
const commission = (over: Partial<CommissionRow> = {}): CommissionRow => ({
  id: `c${++nextCommission}`,
  partner_id: PARTNER,
  purchase_kind: "place_create",
  created_at: "2026-11-20T00:00:00Z",
  code: "MESA2026",
  amount_paid_cents: 90000,
  commission_cents: 27000,
  currency: "mxn",
  taken_back_cents: 0,
  ...over,
});

Deno.test("a code's status: deactivated wins, then expired, else active", () => {
  assertEquals(
    partnerCodeStatus({
      expires_at: "2027-06-01T00:00:00Z",
      deactivated_at: null,
    }, NOW),
    "active",
  );
  assertEquals(
    partnerCodeStatus({
      expires_at: "2026-12-01T00:00:00Z",
      deactivated_at: null,
    }, NOW),
    "expired",
  );
  assertEquals(
    partnerCodeStatus({
      expires_at: "2026-12-05T12:00:00Z",
      deactivated_at: null,
    }, NOW),
    "expired",
  );
  assertEquals(
    partnerCodeStatus({
      expires_at: "2026-12-01T00:00:00Z",
      deactivated_at: "2026-11-01T00:00:00Z",
    }, NOW),
    "deactivated",
  );
});

Deno.test("totals are per currency in minor units; what a refund or a lost dispute took back is not kept", () => {
  assertEquals(
    totalsByCurrency([
      commission(),
      commission({ taken_back_cents: 13500 }),
      commission({ taken_back_cents: 27000 }),
      commission({ currency: "usd", amount_paid_cents: 4500, commission_cents: 1350 }),
    ]),
    [
      { currency: "mxn", purchases: 3, paid_cents: 270000, commission_cents: 40500 },
      { currency: "usd", purchases: 1, paid_cents: 4500, commission_cents: 1350 },
    ],
  );
});

Deno.test("the list returns each partner with their codes, statuses and totals", async () => {
  const partners = [
    {
      id: PARTNER,
      consumer_id: PARTNER_ACCOUNT,
      created_at: "2026-11-01T00:00:00Z",
      deactivated_at: null,
      consumer: { full_name: "Ana Pérez", first_name: null, last_name: null },
    },
    {
      id: "66666666-6666-4666-8666-666666666666",
      consumer_id: null,
      created_at: "2026-10-01T00:00:00Z",
      deactivated_at: null,
      consumer: null,
    },
  ];
  const codes = [
    {
      id: OTHER_CODE_ID,
      code: "OLD2026",
      partner_id: PARTNER,
      created_at: "2026-11-01T00:00:00Z",
      expires_at: "2027-11-01T00:00:00Z",
      deactivated_at: "2026-11-15T00:00:00Z",
      deactivated_by: "admin",
    },
    {
      id: CODE_ID,
      code: "MESA2026",
      partner_id: PARTNER,
      created_at: "2026-11-15T00:00:00Z",
      expires_at: "2027-11-15T00:00:00Z",
      deactivated_at: null,
      deactivated_by: null,
    },
  ];
  const commissions = [
    commission({ id: "c-new", created_at: "2026-11-20T00:00:00Z" }),
    commission({
      id: "c-old",
      code: "OLD2026",
      purchase_kind: "premier",
      created_at: "2026-11-10T00:00:00Z",
    }),
  ];
  const { client, ops } = fakeAdmin({
    table: (op) => ({
      data: op.table === "partners"
        ? partners
        : op.table === "partner_codes"
        ? codes
        : op.table === "payees"
        ? [{ id: "payee-1", consumer_id: PARTNER_ACCOUNT, ready: true, stripe_payout_method_id: "pm_1" }]
        : op.table === "payouts"
        ? [{
          id: "po-1",
          payee_id: "payee-1",
          amount_cents: 27000,
          currency: "mxn",
          status: "posted",
          failure_code: null,
          stripe_payout_id: "obp_1",
          stripe_payout_method_id: "pm_1",
          created_at: "2026-11-11T00:00:00Z",
          posted_at: "2026-11-12T00:00:00Z",
        }]
        : commissions,
    }),
    rpc: (name) => {
      if (name === "partner_commission_standing") {
        return {
          data: [
            { commission_id: "c-new", partner_id: PARTNER, currency: "mxn", kept_cents: 27000, payout_id: null, standing: "payable" },
            { commission_id: "c-old", partner_id: PARTNER, currency: "mxn", kept_cents: 27000, payout_id: "po-1", standing: "in_payout" },
          ],
        };
      }
      return { data: name === "referral_ledger" ? [{ partner_id: PARTNER, currency: "mxn", debt_cents: 0, amount_cents: 27000, below_minimum: false }] : [] };
    },
  });

  const res = await listPartnersForAdmin(client, { livemode: false, now: NOW });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.test_mode, true);
  assertEquals(
    ops.find((o) => o.table === "partner_commissions")?.filters.livemode,
    false,
    "commissions of this Stripe mode only",
  );
  assert(ops.every((o) => o.kind === "select"), "the list writes nothing");

  const [ana, gone] = body.partners;
  assertEquals(ana.name, "Ana Pérez");
  assertEquals(ana.bank_ready, true);
  assertEquals(
    ana.money.map((m: Record<string, unknown>) => [m.currency, m.ready_cents, m.paid_cents, m.next_payout_cents]),
    [["mxn", 27000, 27000, 27000]],
  );
  assertEquals(
    ana.codes.map((
      c: { code: string; status: string; purchases: number },
    ) => [c.code, c.status, c.purchases]),
    [
      ["MESA2026", "active", 1],
      ["OLD2026", "deactivated", 1],
    ],
  );
  assertEquals(ana.purchases, 2);
  assertEquals(ana.totals, [{
    currency: "mxn",
    purchases: 2,
    paid_cents: 180000,
    commission_cents: 54000,
  }]);
  // Opening the row (MESITA-5755): every commission on any of the partner's
  // codes, newest first, with what was bought and where it stands.
  assertEquals(ana.commissions, [
    {
      id: "c-new",
      created_at: "2026-11-20T00:00:00Z",
      code: "MESA2026",
      purchase_kind: "place_create",
      amount_paid_cents: 90000,
      commission_cents: 27000,
      currency: "mxn",
      state: "ready",
      paid_at: null,
    },
    {
      id: "c-old",
      created_at: "2026-11-10T00:00:00Z",
      code: "OLD2026",
      purchase_kind: "premier",
      amount_paid_cents: 90000,
      commission_cents: 27000,
      currency: "mxn",
      state: "paid",
      paid_at: "2026-11-12T00:00:00Z",
    },
  ]);
  assertEquals(gone.commissions, []);
  assertEquals(gone.name, "Deleted account");
  assertEquals(gone.bank_ready, false);
  assertEquals(gone.money, []);
  assertEquals(gone.codes, []);
  assertEquals(gone.totals, []);
});

Deno.test("a commission is counted on its own partner's code only", () => {
  const out = foldPartners(
    [{
      id: PARTNER,
      consumer_id: null,
      created_at: "2026-11-01T00:00:00Z",
      deactivated_at: null,
      consumer: null,
    }],
    [{
      id: CODE_ID,
      code: "MESA2026",
      partner_id: PARTNER,
      created_at: "2026-11-01T00:00:00Z",
      expires_at: "2027-11-01T00:00:00Z",
      deactivated_at: null,
      deactivated_by: null,
    }],
    [commission({ partner_id: "77777777-7777-4777-8777-777777777777" })],
    NO_MONEY,
    NOW,
  );
  assertEquals(out[0].purchases, 0);
  assertEquals(
    out[0].commissions,
    [],
    "another partner's commission is never listed here",
  );
});

Deno.test("a partner who left: their live code reads deactivated from when they left", () => {
  const LEFT = "2026-12-01T00:00:00Z";
  const out = foldPartners(
    [{
      id: PARTNER,
      consumer_id: PARTNER_ACCOUNT,
      created_at: "2026-11-01T00:00:00Z",
      deactivated_at: LEFT,
      consumer: null,
    }],
    [
      {
        id: CODE_ID,
        code: "MESA2026",
        partner_id: PARTNER,
        created_at: "2026-11-15T00:00:00Z",
        expires_at: "2027-11-15T00:00:00Z",
        deactivated_at: null,
        deactivated_by: null,
      },
      {
        id: OTHER_CODE_ID,
        code: "OLD2026",
        partner_id: PARTNER,
        created_at: "2026-11-01T00:00:00Z",
        expires_at: "2027-11-01T00:00:00Z",
        deactivated_at: "2026-11-10T00:00:00Z",
        deactivated_by: "admin",
      },
    ],
    [],
    NO_MONEY,
    NOW,
  );
  const [live, old] = out[0].codes;
  assertEquals([
    live.code,
    live.status,
    live.deactivated_at,
    live.deactivated_by,
  ], ["MESA2026", "deactivated", LEFT, null]);
  assertEquals([old.code, old.status, old.deactivated_at, old.deactivated_by], [
    "OLD2026",
    "deactivated",
    "2026-11-10T00:00:00Z",
    "admin",
  ], "an earlier deactivation stays");
});

Deno.test("a failed read is a 500, never a partial list", async () => {
  const { client } = fakeAdmin({
    table: (op) =>
      op.table === "partner_commissions"
        ? { error: { message: "boom" } }
        : { data: [] },
  });
  const res = await listPartnersForAdmin(client, { livemode: true, now: NOW });
  assertEquals(res.status, 500);
});

// ── the switch ──────────────────────────────────────────────────────────────

type StoredCode = {
  id: string;
  code: string;
  partner_id: string;
  created_at: string;
  expires_at: string;
  deactivated_at: string | null;
  deactivated_by: string | null;
};

/** The database's clock, a few seconds behind the function's: the stamp a
 *  deactivate stores is this one, never the function's (MESITA-5894). */
const DB_CLOCK = "2026-12-05T11:59:57.000Z";

/** A database with one live code; updates and ledger inserts change it. */
function liveDb() {
  const code: StoredCode = {
    id: CODE_ID,
    code: "MESA2026",
    partner_id: PARTNER,
    created_at: "2026-11-01T00:00:00Z",
    expires_at: "2027-11-01T00:00:00Z",
    deactivated_at: null,
    deactivated_by: null,
  };
  const events: Array<Record<string, unknown>> = [];
  const sent: Array<Record<string, unknown>> = [];
  const table = (op: FakeOp): FakeResult => {
    if (op.table === "admin_operator_events" && op.kind === "insert") {
      events.push(op.payload as Record<string, unknown>);
      return { data: null };
    }
    if (op.table !== "partner_codes") return { data: null };
    const hit = op.filters.id === code.id || op.filters.code === code.code;
    if (op.kind === "update") {
      if (
        !hit ||
        (op.filters["deactivated_at:is"] === null &&
          code.deactivated_at !== null)
      ) return { data: null };
      sent.push(op.payload as Record<string, unknown>);
      // Postgres reads the input 'now' as its own clock.
      const p = op.payload as Record<string, unknown>;
      Object.assign(
        code,
        p,
        p.deactivated_at === "now" ? { deactivated_at: DB_CLOCK } : {},
      );
      return { data: { ...code } };
    }
    if (!hit) return { data: null };
    return {
      data: {
        ...code,
        partner: { consumer_id: PARTNER_ACCOUNT, deactivated_at: null },
      },
    };
  };
  return { code, events, sent, ...fakeAdmin({ table }) };
}

Deno.test("after a deactivate the code check answers not_found, and the partner can make a new code from that moment", async () => {
  const db = liveDb();
  assertEquals(
    (await checkPartnerCode(
      db.client,
      { code: "MESA2026", payerId: PAYER },
      NOW,
    )).status,
    "ok",
  );

  const res = await deactivatePartnerCode(db.client, { id: ADMIN }, {
    code_id: CODE_ID,
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body, {
    ok: true,
    code_id: CODE_ID,
    code: "MESA2026",
    deactivated_at: DB_CLOCK,
    already: false,
  });
  assertEquals(db.code.deactivated_by, "admin");
  assertEquals(
    db.sent[0].deactivated_at,
    "now",
    "the database stamps the time, not the function",
  );

  assertEquals(
    await checkPartnerCode(
      db.client,
      { code: "mesa2026", payerId: PAYER },
      NOW + 1,
    ),
    { status: "not_found" },
  );

  // partner_codes_one_live_per_partner: a code is live over
  // [created_at, least(expires_at, deactivated_at)). Deactivating ends that
  // range now, so a new code created from now on does not overlap it.
  const liveEnd = Math.min(
    Date.parse(db.code.expires_at),
    Date.parse(db.code.deactivated_at!),
  );
  assert(liveEnd <= NOW, "the old code's live range ends at the deactivate");
});

Deno.test("a deactivate writes one admin_operator_events row naming the admin and the code", async () => {
  const db = liveDb();
  await deactivatePartnerCode(db.client, { id: ADMIN }, { code_id: CODE_ID });
  assertEquals(db.events.length, 1);
  assertEquals(db.events[0].actor_user_id, ADMIN);
  assertEquals(db.events[0].verb, "update");
  assertEquals(db.events[0].outcome, "succeeded");
  assertEquals(db.events[0].source, "admin-partner-code-deactivate");
  assertEquals(db.events[0].detail, {
    action: "partner_code_deactivate",
    code_id: CODE_ID,
    code: "MESA2026",
    partner_id: PARTNER,
  });
});

Deno.test("deactivating twice is harmless: the first time stays, nothing more is logged", async () => {
  const db = liveDb();
  await deactivatePartnerCode(db.client, { id: ADMIN }, { code_id: CODE_ID });
  const again = await deactivatePartnerCode(db.client, { id: ADMIN }, {
    code_id: CODE_ID,
  });
  assertEquals(again.status, 200);
  const body = await again.json();
  assertEquals(body.already, true);
  assertEquals(body.deactivated_at, DB_CLOCK);
  assertEquals(db.code.deactivated_at, DB_CLOCK);
  assertEquals(db.events.length, 1);
});

Deno.test("two deactivates at once: one changes the code and logs, the other answers already", async () => {
  const db = liveDb();
  const answers = await Promise.all([
    deactivatePartnerCode(db.client, { id: ADMIN }, { code_id: CODE_ID }),
    deactivatePartnerCode(db.client, { id: ADMIN }, { code_id: CODE_ID }),
  ]);
  const bodies = await Promise.all(answers.map((r) => r.json()));
  assertEquals(bodies.map((b) => b.already).sort(), [false, true]);
  assertEquals(db.events.length, 1);
});

Deno.test("an unknown code id answers 404; a malformed one 400; neither logs", async () => {
  const db = liveDb();
  const unknown = await deactivatePartnerCode(db.client, { id: ADMIN }, {
    code_id: OTHER_CODE_ID,
  });
  assertEquals(unknown.status, 404);
  assertEquals((await unknown.json()).code, "not_found");
  const bad = await deactivatePartnerCode(db.client, { id: ADMIN }, {
    code_id: "MESA2026",
  });
  assertEquals(bad.status, 400);
  assertEquals(db.events.length, 0);
  assertEquals(db.code.deactivated_at, null);
});

// ── renewal at the edge (MESITA-5934) ───────────────────────────────────────

Deno.test("MESITA-5934: the grace is at least 25 hours, so a late 00:15 run still finds the code live", () => {
  assert(PARTNER_CODE_RENEWAL_GRACE_MS >= 25 * 60 * 60 * 1000);
  const at = (iso: string, deactivated_at: string | null = null) =>
    inRenewalGrace({ expires_at: iso, deactivated_at }, NOW);
  // Expired at 00:15:01 the day before: the next run is 24h later, and late.
  assertEquals(
    at("2026-12-04T11:00:01Z"),
    true,
    "24h59m past is still in the grace",
  );
  assertEquals(at("2026-12-04T11:00:00Z"), false, "25h past is not");
  assertEquals(at("2026-12-05T12:00:00Z"), true, "at its date");
  assertEquals(at("2026-12-05T12:00:01Z"), false, "not yet at its date");
  assertEquals(
    at("2026-12-05T11:00:00Z", "2026-12-05T10:00:00Z"),
    false,
    "a code turned off is never in the grace",
  );
});

Deno.test("MESITA-5934: the renewed date is the roll's: 12 UTC calendar months, 29 February clamped", () => {
  assertEquals(
    renewedExpiry("2026-12-05T01:00:00Z"),
    "2027-12-05T01:00:00.000Z",
  );
  assertEquals(
    renewedExpiry("2028-02-29T10:00:00Z"),
    "2029-02-28T10:00:00.000Z",
  );
  assertEquals(
    renewedExpiry("2027-01-31T00:15:00Z"),
    "2028-01-31T00:15:00.000Z",
  );
});

Deno.test("MESITA-5934: Admin shows a code in its grace that renews as active with the date the roll will write, one that does not as expired", async () => {
  const partners = [
    {
      id: PARTNER,
      consumer_id: PARTNER_ACCOUNT,
      created_at: "2025-11-01T00:00:00Z",
      deactivated_at: null,
      consumer: null,
    },
    {
      id: "66666666-6666-4666-8666-666666666666",
      consumer_id: null,
      created_at: "2025-10-01T00:00:00Z",
      deactivated_at: null,
      consumer: null,
    },
  ];
  const codes = [
    {
      id: CODE_ID,
      code: "RENUEVA",
      partner_id: PARTNER,
      created_at: "2025-12-05T01:00:00Z",
      expires_at: "2026-12-05T01:00:00Z",
      deactivated_at: null,
      deactivated_by: null,
    },
    {
      id: OTHER_CODE_ID,
      code: "SEACABA",
      partner_id: "66666666-6666-4666-8666-666666666666",
      created_at: "2025-12-05T01:00:00Z",
      expires_at: "2026-12-05T01:00:00Z",
      deactivated_at: null,
      deactivated_by: null,
    },
    {
      id: "77777777-7777-4777-8777-777777777777",
      code: "VIEJO",
      partner_id: PARTNER,
      created_at: "2024-01-01T00:00:00Z",
      expires_at: "2025-01-01T00:00:00Z",
      deactivated_at: null,
      deactivated_by: null,
    },
  ];
  const { client, rpcs } = fakeAdmin({
    table: (op) => ({
      data: op.table === "partners"
        ? partners
        : op.table === "partner_codes"
        ? codes
        : [],
    }),
    rpc: (name, args) => ({ data: name === "partner_code_renews" ? args.p_code === "RENUEVA" : [] }),
  });
  const body =
    await (await listPartnersForAdmin(client, { livemode: false, now: NOW }))
      .json();
  const byCode = new Map(
    body.partners.flatMap((p: { codes: Array<{ code: string }> }) => p.codes)
      .map((c: { code: string }) => [c.code, c]),
  );
  assertEquals(byCode.get("RENUEVA"), {
    ...byCode.get("RENUEVA") as object,
    status: "active",
    expires_at: "2027-12-05T01:00:00.000Z",
  });
  assertEquals((byCode.get("SEACABA") as { status: string }).status, "expired");
  assertEquals((byCode.get("VIEJO") as { status: string }).status, "expired");
  assertEquals(
    rpcs.filter((r) => r.name === "partner_code_renews").map((r) => r.args.p_code).sort(),
    ["RENUEVA", "SEACABA"],
    "only codes in the grace are asked about",
  );

  const down = fakeAdmin({
    table: (op) => ({
      data: op.table === "partners"
        ? partners
        : op.table === "partner_codes"
        ? codes
        : [],
    }),
    rpc: () => ({ error: { message: "down" } }),
  });
  assertEquals(
    (await listPartnersForAdmin(down.client, { livemode: false, now: NOW }))
      .status,
    500,
    "a failed rule read is a 500, never a guess",
  );
});
