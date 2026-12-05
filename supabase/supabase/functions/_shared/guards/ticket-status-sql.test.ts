// MESITA-5544 — the database has a SQL copy of the ticket catalog's mappers
// (ticket_visit_status, ticket_visit_cancel_reason, ticket_voucher_status,
// ticket_gift_status), because Monitor's lists are built in SQL. SQL cannot
// import tickets/catalog.ts, so two tests hold the copy to it:
//   - pgTAP (tests/database/ticket_status.test.sql) runs the SQL on one line
//     per case and pins its answer;
//   - this test reads those same lines, runs the catalog's own mapper on the
//     same arguments and refuses a different answer.
// It also refuses a stored value with no line, and an answer the catalog does
// not hold. A status added to the catalog, or a stored value added to
// STORED_STATUSES, fails here until the SQL and its pin lines follow.
// MESITA-5702: ticket_visit_cancel_reason also has a five-argument form whose
// last argument is the stored pay_bills.cancel_reason, and the SQL list of
// reasons (ticket_visit_cancel_reasons, the column's CHECK) is held to
// VISIT_CANCEL_REASONS here too.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  giftTicketStatus,
  STORED_STATUSES,
  ticketStatuses,
  VISIT_CANCEL_REASONS,
  visitCancelReason,
  visitTicketStatus,
  voucherTicketStatus,
} from "../tickets/catalog.ts";

const PGTAP = new URL("../../../tests/database/ticket_status.test.sql", import.meta.url);

type Pin = { fn: string; args: (string | boolean | null)[]; want: string | null; line: string };

/** One SQL literal: 'text', null, true or false. */
function literal(raw: string, line: string): string | boolean | null {
  const s = raw.trim();
  if (s === "null") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  const m = /^'([^']*)'$/.exec(s);
  assert(m, `not a plain literal: ${s} in: ${line}`);
  return m[1];
}

function readPins(sql: string): Pin[] {
  const pins: Pin[] = [];
  for (const line of sql.split("\n")) {
    if (!line.startsWith("select is(public.ticket_")) continue;
    if (line.startsWith("select is(public.ticket_visit_cancel_reasons()")) continue;
    const m = /^select is\(public\.(ticket_\w+)\(([^()]*)\), ('(\w+)'|null::text), '/.exec(line);
    assert(m, `a pin line this test cannot read: ${line}`);
    pins.push({ fn: m[1], args: m[2].split(",").map((a) => literal(a, line)), want: m[4] ?? null, line });
  }
  return pins;
}

const pins = readPins(await Deno.readTextFile(PGTAP));
const of = (fn: string) => pins.filter((p) => p.fn === fn);
const text = (v: string | boolean | null) => (typeof v === "string" ? v : null);

/** The catalog's answer for one pin line's arguments. */
function catalogAnswer(p: Pin): string | null {
  const [a, b, c, d, e] = p.args;
  switch (p.fn) {
    case "ticket_visit_status":
      return visitTicketStatus({ status: String(a) });
    case "ticket_visit_cancel_reason":
      assert(p.args.length === 4 || p.args.length === 5, `four or five arguments: ${p.line}`);
      return visitCancelReason({
        status: String(a),
        ended_by: text(b),
        left_by: text(c),
        not_mine: d === null ? null : d === true,
        cancel_reason: p.args.length === 5 ? text(e) : undefined,
      });
    case "ticket_voucher_status":
      return voucherTicketStatus(
        { status: String(a), dispute_status: text(b), paid_at: text(c), bonus_available_at: text(d) },
        Date.parse(String(e)),
      );
    case "ticket_gift_status":
      return giftTicketStatus({ status: String(a) });
    default:
      throw new Error(`no catalog mapper for ${p.fn}: ${p.line}`);
  }
}

Deno.test("ticket status SQL: every pgTAP pin line answers what the catalog answers", () => {
  assert(pins.length > 0, "no pin lines found in ticket_status.test.sql");
  for (const p of pins) {
    if (p.fn === "ticket_voucher_status") {
      assert(Number.isFinite(Date.parse(String(p.args[4]))), `now must be an ISO timestamp: ${p.line}`);
    }
    assertEquals(p.want, catalogAnswer(p), `pgTAP pins the SQL to an answer the catalog does not give: ${p.line}`);
  }
});

Deno.test("ticket status SQL: every stored value of the three tables has a pin line", () => {
  const pinned = (fn: string) => [...new Set(of(fn).filter((p) => p.want !== null).map((p) => String(p.args[0])))].sort();
  assertEquals(pinned("ticket_visit_status"), [...STORED_STATUSES.visit].sort());
  assertEquals(pinned("ticket_voucher_status"), [...STORED_STATUSES.voucher].sort());
  assertEquals(pinned("ticket_gift_status"), [...STORED_STATUSES.gift].sort());
});

Deno.test("ticket status SQL: the pinned answers are the catalog's keys, all of them", () => {
  const answers = (fn: string) => [...new Set(of(fn).map((p) => p.want).filter((w) => w !== null))].sort();
  const keys = (type: "visit" | "voucher" | "gift") => ticketStatuses(type).map((s) => s.key).sort();
  assertEquals(answers("ticket_visit_status"), keys("visit"));
  assertEquals(answers("ticket_voucher_status"), keys("voucher"));
  assertEquals(answers("ticket_gift_status"), keys("gift"));
  assertEquals(answers("ticket_visit_cancel_reason"), Object.keys(VISIT_CANCEL_REASONS).sort());
});

Deno.test("ticket status SQL: a value no table holds is pinned to no status", () => {
  for (const fn of ["ticket_visit_status", "ticket_voucher_status", "ticket_gift_status"]) {
    assert(of(fn).some((p) => p.want === null), `${fn} has no pin line for an unknown value`);
  }
});

Deno.test("ticket status SQL: the SQL list of cancel reasons is the catalog's, in its order (MESITA-5702)", async () => {
  const sql = await Deno.readTextFile(PGTAP);
  const line = sql.split("\n").find((l) => l.startsWith("select is(public.ticket_visit_cancel_reasons()"));
  assert(line, "no pin line for ticket_visit_cancel_reasons() in ticket_status.test.sql");
  const m = /array\[([^\]]*)\]::text\[\]/.exec(line);
  assert(m, `a reasons line this test cannot read: ${line}`);
  const keys = m[1].split(",").map((k) => literal(k, line));
  assertEquals(keys, Object.keys(VISIT_CANCEL_REASONS));
});
