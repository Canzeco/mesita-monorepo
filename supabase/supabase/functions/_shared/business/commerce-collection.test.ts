// MESITA-7130: the case file prints only what it names, escaped; staff's
// actions reach the database whole and its refusals keep their code. Who may
// do what is the database's (commerce_collection.test.sql).

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { caseFile } from "./case-file.ts";
import { handleCaseFile, handleCollection } from "./commerce-collection.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [PLACE, ACCOUNT, STAFF] = [id(1), id(2), id(3)];
const SCRIPT = `<img src=x onerror="alert('1')">&`;

const DATA = {
  ok: true,
  made_at: "2026-12-16T18:00:00Z",
  place: { name: `Fogón ${SCRIPT}`, address: SCRIPT },
  account: {
    number: 1, status: "in_collection", opened_at: "2026-10-01T00:00:00Z", terminated_at: "2026-12-10T20:30:00Z", terminated_role: "staff",
    terminated_by_email: SCRIPT, test_mode: false,
  },
  company: { legal_name: SCRIPT, tax_id: "PRO010101AA1", signer: SCRIPT, contact_phone: SCRIPT, given_at: "2026-10-02T00:00:00Z" },
  contract: { terms_version: SCRIPT, text: `Cláusula 1. ${SCRIPT}`, text_sha256: "abc123", email: SCRIPT, role: "owner", signed_at: "2026-10-02T00:00:00Z", ip: SCRIPT, user_agent: SCRIPT },
  debt: { owed_cents: 6600000, currency: "mxn", guests: 41, bought_cents: 7000000, bonus_cents: 600000, used_cents: -1000000, reversed_cents: 0, other_cents: 0, late_cents: null, fee_cents: 382000 },
  notices: [{ sent_to: "owner", how: "letter", sent_on: "2026-12-12", note: SCRIPT, by_email: SCRIPT, at: "2026-12-12T00:00:00Z" }],
  payments: [{ paid_by: "owner", status: "expired", total_cents: 6982000, refunded_cents: 0, dispute_status: null, started_at: "2026-12-11T00:00:00Z", paid_at: null }],
  collection: [{ kind: "sent", agency: SCRIPT, note: SCRIPT, by_email: SCRIPT, at: "2026-12-15T00:00:00Z" }],
};

Deno.test("the case file escapes every value and loads or runs nothing", () => {
  for (const lang of ["es", "en"] as const) {
    const { html } = caseFile(DATA, lang);
    assertEquals(html.includes("<img"), false);
    assertEquals(/<(script|link|iframe|img|form|a)\b/i.test(html), false);
    assertEquals(/https?:\/\//.test(html), false);
    assertStringIncludes(html, "default-src 'none'");
  }
});

Deno.test("a field the file does not name never reaches it", () => {
  const leak = "LEAKED";
  const add = (o: Record<string, unknown>) => ({ ...o, consumer_id: leak, guest_name: leak, reference: leak, stripe_charge_id: leak, guests_list: [leak] });
  const { html } = caseFile({
    ...add(DATA), place: add(DATA.place), account: { ...add(DATA.account), terminated_note: leak }, company: { ...add(DATA.company), monthly_sales: leak },
    contract: add(DATA.contract), debt: add(DATA.debt),
    notices: DATA.notices.map(add), payments: DATA.payments.map((p) => ({ ...add(p), note: leak })), collection: DATA.collection.map(add),
  }, "es");
  assertEquals(html.includes(leak), false);
});

Deno.test("the debt, its guests as a number, and what is not set or not signed", () => {
  const en = caseFile(DATA, "en");
  for (const said of ["66,000.00 MXN", "<td class=\"num\">41</td>", "PRO010101AA1", "abc123", "Not set", "Not paid"]) assertStringIncludes(en.html, said);
  assertEquals(en.filename, "case-file-fogon-img-src-x-onerror-alert-1-1-2026-12-16.html");
  const bare = caseFile({ ...DATA, contract: null, company: null, notices: [], payments: [], collection: [] }, "en").html;
  for (const said of ["No signature of the Partner account", "Nobody has tried to pay", "Never sent to collection"]) assertStringIncludes(bare, said);
});

function staff(answers: Record<string, unknown>) {
  const moves: unknown[] = [];
  const admin = fakeAdmin({
    table: (op) => {
      throw new Error(`unexpected ${op.kind} on ${op.table}`);
    },
    rpc: (name) => ({ data: answers[name] ?? { ok: true, status: "in_collection", events: [], notices: [] } }),
  });
  const act = (body: Record<string, unknown>) =>
    handleCollection(admin.client, STAFF, { place_id: PLACE, commerce_account_id: ACCOUNT, ...body }, (m) => (moves.push(m), Promise.resolve()));
  return { admin, moves, act };
}

Deno.test("sending names the agency, the note and who; a refusal writes no event", async () => {
  const s = staff({});
  const res = await s.act({ action: "send", agency: " Cobranza ", note: " Why " });
  assertEquals([res.status, (await res.json()).collection.status], [200, "in_collection"]);
  assertEquals(s.admin.rpcs[0].args, { p_place_id: PLACE, p_commerce_account_id: ACCOUNT, p_action: "send", p_agency: "Cobranza", p_note: "Why", p_by: STAFF });
  assertEquals(s.moves.length, 1);

  const no = staff({ commerce_collection_move: { ok: false, code: "not_payment_due" } });
  const refused = await no.act({ action: "send", agency: "A", note: "B" });
  assertEquals([refused.status, (await refused.json()).code, no.moves.length], [409, "not_payment_due", 0]);
  for (const [body, code] of [[{ action: "settle" }, "bad_request"], [{ action: "notice", sent_on: "yesterday" }, "bad_date"], [{ action: "send", place_id: "x" }, "bad_request"]] as const) {
    const r = staff({});
    assertEquals([(await (await r.act(body)).json()).code, r.admin.rpcs.length], [code, 0]);
  }
});

Deno.test("only money staff could not recover tells its guests, and a refusal tells nobody", async () => {
  const run = async (action: string, answer: Record<string, unknown>) => {
    const reads: string[] = [];
    const admin = fakeAdmin({
      table: (op) => (reads.push(op.table), { data: [] }),
      rpc: (name) => ({ data: name === "commerce_collection_move" ? answer : { ok: true, status: "in_collection", events: [], notices: [] } }),
    });
    const res = await handleCollection(admin.client, STAFF, { place_id: PLACE, commerce_account_id: ACCOUNT, action, note: "Why" }, () => Promise.resolve());
    await new Promise((done) => setTimeout(done, 0));
    return [res.status, reads];
  };
  assertEquals(await run("not_recovered", { ok: true }), [200, ["consumer_notifications"]]);
  assertEquals(await run("take_back", { ok: true }), [200, []]);
  assertEquals(await run("not_recovered", { ok: false, code: "payment_in_review" }), [409, []]);
});

Deno.test("no case file without the database's line of it", async () => {
  const at = { place_id: PLACE, commerce_account_id: ACCOUNT };
  const off = staff({ commerce_case_file: { ok: false, code: "not_available" } });
  const refused = await handleCaseFile(off.admin.client, STAFF, { ...at, lang: "es" });
  const body = await refused.json();
  assertEquals([refused.status, body.code, body.html], [404, "not_available", undefined]);
  const on = staff({ commerce_case_file: DATA });
  const made = await handleCaseFile(on.admin.client, STAFF, { ...at, lang: "es" });
  assertEquals([on.admin.rpcs[0].args.p_by, made.headers.get("Cache-Control")], [STAFF, "no-store"]);
  assert((await made.json()).html.startsWith("<!doctype html>"));
  assertEquals((await handleCaseFile(on.admin.client, STAFF, at)).status, 400);
});
