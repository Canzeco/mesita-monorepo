// The owner accepts an approved credit line (MESITA-6751): acceptCreditLine's
// guards over fake deps. Money path: a wrong guard puts a line live that the
// owner never agreed to, or fixes it at a rate the owner never read.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { type AcceptDeps, acceptCreditLine } from "./credit-line-accept.ts";
import { CREDIT_TERMS_VERSION, type CreditLineRow } from "./credit-lines.ts";
import { parseCreditLineAccept } from "./credit-lines-parse.ts";

const LINE = "22222222-2222-4222-8222-222222222222";

function row(over: Partial<CreditLineRow> = {}): CreditLineRow {
  return {
    id: LINE,
    place_id: "33333333-3333-4333-8333-333333333333",
    livemode: false,
    request_id: "11111111-1111-4111-8111-111111111111",
    usd_cents: 100_000,
    currency: "mxn",
    // The request day's preview: not the line's numbers.
    fx_rate: "17.00000000",
    fx_date: "2026-12-01",
    fx_source: "ecb",
    local_cents: 1_700_000,
    fee_min_bps: 0,
    fee_max_bps: 0,
    fee_bps: 0,
    terms_version: CREDIT_TERMS_VERSION,
    status: "approved",
    signed_by_email: "owner@example.com",
    signed_at: "2026-12-01T18:00:00Z",
    decided_at: "2026-12-05T10:00:00Z",
    decision_note: null,
    ended_at: null,
    end_note: null,
    accepted_at: null,
    accepted_by_email: null,
    ...over,
  };
}

type Written = Parameters<AcceptDeps["write"]>[0];

function deps(over: Partial<AcceptDeps> = {}, line: CreditLineRow | null = row()): AcceptDeps & { writes: Written[] } {
  const writes: Written[] = [];
  let current = line;
  return {
    isOwner: true,
    line: () => Promise.resolve(current),
    stripeCharging: () => Promise.resolve(true),
    contractSigned: () => Promise.resolve(true),
    currency: "MXN",
    termsVersion: CREDIT_TERMS_VERSION,
    rate: () => Promise.resolve({ ok: true, quote: "MXN", rate: "18.50000000", rate_date: "2026-12-11", source: "ecb" }),
    write: (w) => {
      writes.push(w);
      current = current && {
        ...current,
        fx_rate: w.fx_rate,
        fx_date: w.fx_date,
        local_cents: w.local_cents,
        terms_version: w.terms_version,
        accepted_at: "2026-12-11T12:00:00Z",
      };
      return Promise.resolve({ ok: true, replay: false });
    },
    writes,
    ...over,
  };
}

const ask = { line_id: LINE, fx_date: "2026-12-11", terms_version: CREDIT_TERMS_VERSION as string | null };

Deno.test("accept: fixes the acceptance day's rate and the local amount, not the request's", async () => {
  const d = deps();
  const r = await acceptCreditLine(d, ask);
  assertEquals(r.ok, true);
  assertEquals(d.writes, [{ fx_rate: "18.50000000", fx_date: "2026-12-11", fx_source: "ecb", local_cents: 1_850_000, terms_version: CREDIT_TERMS_VERSION }]);
  if (r.ok) assertEquals([r.replay, r.line.local_cents, r.line.accepted_at !== null], [false, 1_850_000, true]);
});

Deno.test("accept: a USD place accepts at the identity rate, whatever date it names", async () => {
  const d = deps({
    currency: "USD",
    rate: () => Promise.resolve({ ok: true, quote: "USD", rate: "1", rate_date: "2026-12-11", source: "identity" }),
  }, row({ currency: "usd", fx_source: "identity", fx_rate: "1", local_cents: 100_000 }));
  const r = await acceptCreditLine(d, { ...ask, fx_date: null });
  assertEquals([r.ok, d.writes[0]?.local_cents], [true, 100_000]);
});

Deno.test("accept: a rate of another day, or none named, is rate_changed with the day's amount; nothing written", async () => {
  for (const fx_date of ["2026-12-10", null]) {
    const d = deps();
    const r = await acceptCreditLine(d, { ...ask, fx_date });
    assertEquals(r.ok ? null : [r.code, r.extra], ["rate_changed", { fx_rate: "18.5000", fx_date: "2026-12-11", local_cents: 1_850_000 }]);
    assertEquals(d.writes.length, 0);
  }
});

Deno.test("accept: a line already accepted answers itself, before any other read; nothing written", async () => {
  const d = deps({
    stripeCharging: () => Promise.reject(new Error("not read")),
    rate: () => Promise.reject(new Error("not read")),
  }, row({ accepted_at: "2026-12-06T00:00:00Z", local_cents: 1_750_000 }));
  const r = await acceptCreditLine(d, { ...ask, fx_date: "2020-01-01" });
  assertEquals(r.ok ? [r.replay, r.line.local_cents] : r.code, [true, 1_750_000]);
  assertEquals(d.writes.length, 0);
});

Deno.test("accept: guards answer their codes, in order, and write nothing", async () => {
  const code = async (d: AcceptDeps & { writes: Written[] }, a = ask) => {
    const r = await acceptCreditLine(d, a);
    assertEquals(d.writes.length, 0);
    return r.ok ? "ok" : r.code;
  };
  assertEquals(await code(deps({ isOwner: false })), "not_owner");
  assertEquals(await code(deps({}, null)), "not_found");
  for (const status of ["pending", "rejected", "withdrawn"] as const) {
    assertEquals(await code(deps({}, row({ status, decided_at: status === "pending" ? null : "x" }))), "not_approved", status);
  }
  assertEquals(await code(deps({}, row({ ended_at: "x", end_note: "Owner never accepted" }))), "not_approved", "an ended approval");
  assertEquals(await code(deps({}, row({ fx_source: "manual", usd_cents: null }))), "not_approved", "a granted line has nothing to accept");
  assertEquals(await code(deps({ currency: "USD" })), "currency_mismatch");
  assertEquals(await code(deps({ stripeCharging: () => Promise.resolve(false) })), "stripe_not_charging");
  assertEquals(await code(deps({ contractSigned: () => Promise.resolve(false) })), "needs_contract");
  assertEquals(await code(deps({ stripeCharging: () => Promise.resolve(false), contractSigned: () => Promise.resolve(false) })), "stripe_not_charging");
  assertEquals(await code(deps(), { ...ask, terms_version: "credit-2026-12" }), "terms_changed");
  assertEquals(await code(deps(), { ...ask, terms_version: null }), "terms_changed");
  assertEquals(await code(deps({ rate: () => Promise.resolve({ ok: false, code: "fx_unavailable", status: 503, error: "x", retry_after_s: 300 }) })), "fx_unavailable");
  assertEquals(await code(deps({ rate: () => Promise.resolve({ ok: false, code: "fx_stale", status: 503, error: "x" }) })), "fx_stale");
});

Deno.test("accept: an onboarding step that could not be read throws (a 500), never a false refusal", async () => {
  await assertRejects(() => acceptCreditLine(deps({ stripeCharging: () => Promise.resolve(null) }), ask));
  await assertRejects(() => acceptCreditLine(deps({ contractSigned: () => Promise.resolve(null) }), ask));
});

Deno.test("accept: the row lock's own refusal is answered as its code", async () => {
  const d = deps({ write: () => Promise.resolve({ ok: false, code: "not_approved", status: "ended" }) });
  const r = await acceptCreditLine(d, ask);
  assertEquals(r.ok ? null : [r.code, r.extra], ["not_approved", { status: "ended" }]);
});

Deno.test("accept body: line_id uuid, optional fx_date and terms_version", () => {
  assertEquals(parseCreditLineAccept({ line_id: LINE.toUpperCase(), fx_date: "2026-12-11", terms_version: "credit-2026-12-2" }), {
    line_id: LINE, fx_date: "2026-12-11", terms_version: "credit-2026-12-2",
  });
  assertEquals(parseCreditLineAccept({ line_id: LINE }), { line_id: LINE, fx_date: null, terms_version: null });
  assertEquals("code" in parseCreditLineAccept({ line_id: "x" }), true);
  assertEquals("code" in parseCreditLineAccept({ line_id: LINE, fx_date: "11/12/2026" }), true);
});

Deno.test("accept: the database's needs_guarantor reaches the owner as its own code (MESITA-7125)", async () => {
  const r = await acceptCreditLine(deps({ write: () => Promise.resolve({ ok: false, code: "needs_guarantor" }) }), ask);
  assertEquals(r.ok ? "ok" : r.code, "needs_guarantor");
});
