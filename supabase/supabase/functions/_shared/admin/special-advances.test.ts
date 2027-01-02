// MESITA-7718 (money): Admin's Mesita Capital doors. Pinned: they call nothing
// while the flag is off, send SQL exactly what the admin typed, refuse a body
// with a field wrong, and never write a bank reference to a log line.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { listSpecialAdvances, parseRecord, parseStatus, recordSpecialAdvance, setSpecialAdvanceStatus, withoutReferences } from "./special-advances.ts";

const PLACE = "00000000-0000-4000-8000-0000000a7718";
const ADVANCE = "00000000-0000-4000-8000-0000000e7718";
const ADMIN = "00000000-0000-4000-8000-0000000f7718";
const PAYEE = "acct_1TestPayee7767";

/** Runs `fn` and returns every console line it wrote, joined. */
async function logged(fn: () => Promise<unknown>): Promise<string> {
  const out: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (...a: unknown[]) => void out.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => void out.push(a.map(String).join(" "));
  try {
    await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
  return out.join("\n");
}

Deno.test("Admin's three doors answer 409 capital_off while the flag is off, and call nothing", async () => {
  const admin = fakeAdmin({ table: () => ({ data: { feature_flags: { mesita_capital: false } } }), rpc: () => ({ data: { ok: true } }) });
  const doors = [
    () => listSpecialAdvances(admin.client, { place_id: PLACE }, ADMIN),
    () => recordSpecialAdvance(admin.client, { place_id: PLACE, paid_cents: 10_000_00, face_cents: 20_000_00, paid_reference: "SPEI 0001", payee_stripe_account_id: PAYEE }, ADMIN),
    () => setSpecialAdvanceStatus(admin.client, { advance_id: ADVANCE, action: "pause", reason: "asked" }, ADMIN),
  ];
  for (const door of doors) {
    const res = await door();
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "capital_off");
  }
  assertEquals(admin.rpcs, []);
});

Deno.test("Admin's doors with the flag on: the contract's function and arguments; the bank reference is in no log line", async () => {
  const admin = fakeAdmin({
    table: () => ({ data: { feature_flags: { mesita_capital: true } } }),
    rpc: (name, args): FakeResult => {
      if (name === "special_advance_record") return { data: { ok: true, advance_id: ADVANCE, paid_reference: args.p_paid_reference } };
      if (name === "special_advances_list") return { data: { ok: true, advances: [{ id: ADVANCE, paid_reference: "SPEI-SECRET-0001" }] } };
      return { data: { ok: true, status: "paused" } };
    },
  });
  const answers: Array<[number, Record<string, unknown>]> = [];
  const lines = await logged(async () => {
    for (
      const res of [
        await recordSpecialAdvance(admin.client, { place_id: PLACE, paid_cents: 10_000_00, face_cents: 20_000_00, paid_reference: " SPEI-SECRET-0001 ", payee_stripe_account_id: PAYEE }, ADMIN),
        await listSpecialAdvances(admin.client, { place_id: PLACE }, ADMIN),
        await setSpecialAdvanceStatus(admin.client, { advance_id: ADVANCE, action: "pause", reason: "asked" }, ADMIN),
      ]
    ) answers.push([res.status, await res.json()]);
  });
  assertEquals(admin.rpcs.map((r) => r.name), ["special_advance_record", "special_advances_list", "special_advance_set_status"]);
  assertEquals(admin.rpcs[0].args, { p_place_id: PLACE, p_livemode: false, p_paid_cents: 10_000_00, p_face_cents: 20_000_00, p_paid_reference: "SPEI-SECRET-0001", p_admin: ADMIN, p_payee_stripe_account_id: PAYEE });
  assertEquals(admin.rpcs[1].args, { p_place_id: PLACE, p_livemode: false });
  assertEquals(admin.rpcs[2].args, { p_advance_id: ADVANCE, p_action: "pause", p_reason: "asked", p_admin: ADMIN });
  assertEquals(answers.map(([status]) => status), [200, 200, 200]);
  // Three doors, three log lines, and no reference in any of them.
  assertEquals(lines.split("\n").length, 3);
  assert(!lines.includes("SECRET"), lines);
  assert(lines.includes(ADMIN) && lines.includes(PLACE));
  assertEquals(withoutReferences({ a: 1, paid_reference: "x", p_paid_reference: "q" }), { a: 1 });
});

Deno.test("Admin's bodies: a bad field is named and nothing is called; the face is never below what was paid", () => {
  const good = { place_id: PLACE, paid_cents: 10_000_00, face_cents: 20_000_00, paid_reference: "SPEI 0001", payee_stripe_account_id: PAYEE };
  assertEquals(parseRecord(good), { ok: true, input: good });
  assertEquals(parseRecord({ ...good, face_cents: good.paid_cents }).ok, true);
  // No face: SQL makes it twice what was paid.
  assertEquals(parseRecord({ ...good, face_cents: undefined }), { ok: true, input: { ...good, face_cents: null } });
  const bad = (over: Record<string, unknown>) => {
    const r = parseRecord({ ...good, ...over });
    return r.ok ? null : r.field;
  };
  assertEquals(bad({ place_id: "nope" }), "place_id");
  for (const v of [0, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 2]) assertEquals(bad({ paid_cents: v }), "paid_cents", String(v));
  assertEquals(bad({ face_cents: good.paid_cents - 1 }), "face_cents");
  assertEquals(bad({ face_cents: 0 }), "face_cents");
  for (const v of ["", "   ", null, 7, "x".repeat(201)]) assertEquals(bad({ paid_reference: v }), "paid_reference", String(v));
  // MESITA-7767: no advance without saying who was paid, and only a Stripe account is a payee.
  for (const v of [undefined, null, "", "  ", 7, "mock_acct_1", "acct_", "acct_1 or 1", PLACE]) assertEquals(bad({ payee_stripe_account_id: v }), "payee_stripe_account_id", String(v));

  assertEquals(parseStatus({ advance_id: ADVANCE, action: "resume" }), { ok: true, input: { advance_id: ADVANCE, action: "resume", reason: null } });
  assertEquals(parseStatus({ advance_id: ADVANCE, action: "close", reason: " done " }), { ok: true, input: { advance_id: ADVANCE, action: "close", reason: "done" } });
  const field = (b: Record<string, unknown>) => {
    const r = parseStatus(b);
    return r.ok ? null : r.field;
  };
  assertEquals(field({ advance_id: "x", action: "pause", reason: "r" }), "advance_id");
  assertEquals(field({ advance_id: ADVANCE, action: "delete", reason: "r" }), "action");
  assertEquals(field({ advance_id: ADVANCE, action: "pause" }), null);
  assertEquals(field({ advance_id: ADVANCE, action: "close" }), "reason");
  assertEquals(field({ advance_id: ADVANCE, action: "close", reason: "  " }), "reason");
  assertEquals(field({ advance_id: ADVANCE, action: "resume", reason: 5 }), "reason");
});
