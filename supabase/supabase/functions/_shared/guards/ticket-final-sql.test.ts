// MESITA-5547 — the database refuses a move out of a final status on the
// three ticket tables (pay_bills, wallet_purchases, wallet_gifts), and holds
// each status column to a fixed set with a CHECK. SQL cannot import
// tickets/catalog.ts, so two tests hold the database to it:
//   - pgTAP (tests/database/ticket_final_status.test.sql) reads each CHECK out
//     of pg_constraint and runs ticket_stored_final on one line per stored
//     value, and pins both;
//   - this test reads those same lines and refuses a CHECK that differs from
//     the catalog's STORED_STATUSES, a stored value with no line, and a final
//     flag the catalog does not give.
// A stored value is final when every row holding it reads as one final
// catalog status, whatever its other columns and whatever the clock says. A
// value added to STORED_STATUSES, or a final flag changed in the catalog,
// fails here until the migration and its pin lines follow.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  giftTicketStatus,
  LOST_DISPUTE_STATUS,
  OPEN_DISPUTE_STATUSES,
  STORED_STATUSES,
  ticketStatus,
  visitTicketStatus,
  voucherTicketStatus,
} from "../tickets/catalog.ts";

const PGTAP = new URL("../../../tests/database/ticket_final_status.test.sql", import.meta.url);

type Stored = "visit" | "voucher" | "gift";
const TYPES: readonly Stored[] = ["visit", "voucher", "gift"];
const TABLE: Record<Stored, string> = { visit: "pay_bills", voucher: "wallet_purchases", gift: "wallet_gifts" };

type CheckPin = { table: string; values: string[]; line: string };
type FinalPin = { type: string; status: string; want: boolean | null; line: string };

function readPins(sql: string): { checks: CheckPin[]; finals: FinalPin[] } {
  const checks: CheckPin[] = [];
  const finals: FinalPin[] = [];
  for (const line of sql.split("\n")) {
    if (line.startsWith("select is(pg_temp.check_values(")) {
      const m = /^select is\(pg_temp\.check_values\('(\w+)', '\w+'\), array\[([^\]]*)\], '/.exec(line);
      assert(m, `a CHECK pin line this test cannot read: ${line}`);
      const values = m[2].split(",").map((v) => {
        const q = /^'(\w+)'$/.exec(v.trim());
        assert(q, `not a plain literal: ${v} in: ${line}`);
        return q[1];
      });
      checks.push({ table: m[1], values, line });
    } else if (line.startsWith("select is(internal.ticket_stored_final(")) {
      const m = /^select is\(internal\.ticket_stored_final\('(\w+)', '(\w+)'\), (true|false|null::boolean), '/.exec(line);
      assert(m, `a final pin line this test cannot read: ${line}`);
      finals.push({ type: m[1], status: m[2], want: m[3] === "true" ? true : m[3] === "false" ? false : null, line });
    }
  }
  return { checks, finals };
}

const { checks, finals } = readPins(await Deno.readTextFile(PGTAP));

const NOW = Date.parse("2026-12-04T12:00:00Z");
const PAID_AT = [null, "2026-12-04T10:00:00Z"];
const BONUS_AT = [null, "2026-12-04T11:00:00Z", "2026-12-04T13:00:00Z"];
const DISPUTES = [null, ...OPEN_DISPUTE_STATUSES, LOST_DISPUTE_STATUS, "won", "warning_closed", "charge_refunded"];

/** Every catalog status a row holding this stored value can read as. */
function readings(type: Stored, status: string): string[] {
  const keys = new Set<string | null>();
  if (type === "visit") keys.add(visitTicketStatus({ status }));
  else if (type === "gift") keys.add(giftTicketStatus({ status }));
  else {
    for (const dispute_status of DISPUTES) {
      for (const paid_at of PAID_AT) {
        for (const bonus_available_at of BONUS_AT) {
          keys.add(voucherTicketStatus({ status, dispute_status, paid_at, bonus_available_at }, NOW));
        }
      }
    }
  }
  return [...keys].map((k) => {
    assert(k !== null, `${type}: the catalog has no status for the stored value ${status}`);
    return k;
  });
}

/** Final as stored: one reading, and the catalog marks it final. */
function storedFinal(type: Stored, status: string): boolean {
  const keys = readings(type, status);
  return keys.length === 1 && ticketStatus(type, keys[0])?.final === true;
}

Deno.test("ticket final SQL: each table's CHECK holds the catalog's stored values, all of them and no other", () => {
  assertEquals(checks.map((c) => c.table).sort(), TYPES.map((t) => TABLE[t]).sort(), "one CHECK pin line per ticket table");
  for (const type of TYPES) {
    const pin = checks.find((c) => c.table === TABLE[type]);
    assert(pin);
    assertEquals(pin.values, [...STORED_STATUSES[type]].sort(), `the CHECK on ${TABLE[type]}.status differs from STORED_STATUSES.${type}: ${pin.line}`);
  }
});

Deno.test("ticket final SQL: every stored value of the three tables has one final pin line", () => {
  for (const type of TYPES) {
    const pinned = finals.filter((p) => p.type === type).map((p) => p.status).sort();
    assertEquals(pinned, [...STORED_STATUSES[type]].sort(), `${type}: the final pin lines differ from STORED_STATUSES`);
  }
});

Deno.test("ticket final SQL: a stored value is final exactly when the catalog status it reads as is final", () => {
  assert(finals.length > 0, "no final pin lines found in ticket_final_status.test.sql");
  for (const p of finals) {
    if (!(TYPES as readonly string[]).includes(p.type)) continue;
    assertEquals(p.want, storedFinal(p.type as Stored, p.status), `pgTAP pins a final flag the catalog does not give: ${p.line}`);
  }
});

Deno.test("ticket final SQL: a ticket type with no table here is pinned to no answer", () => {
  const others = finals.filter((p) => !(TYPES as readonly string[]).includes(p.type));
  assert(others.length > 0, "no pin line for a type the triggers do not cover");
  for (const p of others) assertEquals(p.want, null, `a type with no table answers null: ${p.line}`);
});
