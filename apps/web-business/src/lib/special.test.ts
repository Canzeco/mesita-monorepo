// MESITA-7726 — Special vouchers on the Business console: money.
//
// What a failure here would cost: a place reading a share that is not the
// server's (Your share and Mesita's share are never computed here), a count
// that is not the server's, or anything Special on a page while the Special
// gate is off (the server then sends no `special` and no `voucher_kind`, and
// every page must read as it did before).
import { describe, expect, it } from "vitest";
import { CONSOLE_CATALOGS } from "@/i18n/catalogs";
import { createConsoleI18n } from "@/i18n/config";
import { CONSOLE_LANGUAGES } from "@/i18n/languages";
import { voucherTicket, type MonitorRow } from "@/lib/monitor";
import { MONITOR_COLUMNS } from "@/lib/monitor-columns";
import { creditLineCase } from "@/lib/credit-lines";
import { readSpecialPayments, specialRowStatus } from "@/lib/special";
import { voucherKind, voucherName } from "@/lib/ticket-desk";
import { specialSwitchRows } from "@/app/(console)/places/[id]/payments/special-rows";

const EN = createConsoleI18n("en").t;

const row = (payload: Record<string, unknown>): MonitorRow => ({
  id: "0b6f8a52-1c1d-4f0a-9c55-6f6f3a1f2e11",
  at: "2026-12-04T18:00:00Z",
  rank: 0,
  customer: "a".repeat(32),
  other_customer: null,
  guest: "Ana",
  currency: "MXN",
  other: null,
  payload,
  links: [],
});

// Odd figures on purpose: nothing here is 10% or 90% of anything, so a share
// worked out on the client could not land on them.
const SALE = {
  status: "paid",
  ticket_status: "paid",
  voucher: "special_small",
  amount_cents: 20_000,
  paid_cents: 20_000,
  place_share_cents: 2_137,
  mesita_share_cents: 17_863,
  credits_now_cents: 20_000,
  bonus_cents: 6_666,
  bonus_available_at: "2026-12-04T21:00:00Z",
  credit_line_cents: 26_666,
  payment_method: "card",
};

const BLOCK = {
  capacity: { limit_cents: 4_000_000, used_cents: 1_926_666, currency: "mxn" },
  lines: [
    { id: "l1", seq: 1, kind: "signed", state: "live", local_cents: 4_000_000, usd_cents: 200_000, currency: "MXN", used_cents: 0, signed_at: "2026-12-01T12:00:00Z", decided_at: "2026-12-02T12:00:00Z", ended_at: null, decision_note: null, end_note: null, terms_version: "special-2026-12" },
  ],
  catalog: null,
  decision: null,
  advance: "selling",
  offers: [
    { voucher: "special_small", price_cents: 20_000, bonus_cents: 6_666, credit_cents: 26_666, your_share_cents: 2_137, mesita_share_cents: 17_863, left_count: 75 },
    { voucher: "special_big", price_cents: 200_000, bonus_cents: 66_660, credit_cents: 266_660, your_share_cents: 21_370, mesita_share_cents: 178_630, left_count: 0 },
  ],
};

describe("a Special row on Activity › Vouchers", () => {
  it("shows Your share and Mesita's share as the server's two numbers", () => {
    const t = voucherTicket(row({ ...SALE, voucher_kind: "special" }), "America/Mexico_City", EN)!;
    expect(t.paid!.parts).toMatchObject([
      { label: "Your share", cents: 2_137, amount: "MX$21.37" },
      { label: "Mesita's share", cents: 17_863, amount: "MX$178.63" },
    ]);
    const field = (label: string) => t.fields.find((f) => f.label === label)?.value;
    expect(field("Your share")).toBe("MX$21.37");
    expect(field("Mesita's share")).toBe("MX$178.63");
    expect(field("Mesita Capital credit sold")).toBe("MX$266.66");
    const labels = t.fields.map((f) => f.label);
    expect(labels).not.toContain("Place share (accrued)");
    expect(labels).not.toContain("Mesita share (accrued)");
    expect(labels).not.toContain("Prepaid capacity used");
  });

  it("without a share from the server shows none, never one worked out here", () => {
    const t = voucherTicket(row({ ...SALE, voucher_kind: "special", place_share_cents: null, mesita_share_cents: null }), "America/Mexico_City", EN)!;
    expect(t.paid).toBeNull();
    expect(t.fields.map((f) => f.label)).not.toContain("Your share");
    expect(t.fields.map((f) => f.label)).not.toContain("Mesita's share");
  });

  it("is named by its kind, as Standard and Bid rows are", () => {
    const name = MONITOR_COLUMNS.vouchers[0];
    expect(name.text(row({ ...SALE, voucher_kind: "special" }), "UTC")).toBe("Special · Small");
    expect(name.text(row({ voucher: "special_big", voucher_kind: "special" }), "UTC")).toBe("Special · Big");
    expect(name.text(row({ voucher: "voucher_200", voucher_kind: "standard" }), "UTC")).toBe("Standard · Small");
    expect(name.text(row({ voucher: "voucher_5000", voucher_kind: "standard" }), "UTC")).toBe("Standard · Big");
    expect(name.text(row({ voucher: "bid", voucher_kind: "bid" }), "UTC")).toBe("Bid");
  });
});

describe("with the Special gate off", () => {
  it("a voucher row reads exactly as before: today's name, today's labels", () => {
    const off = row(SALE); // the same sale, no voucher_kind: what the server sends with the gate off
    expect(voucherKind(off.payload.voucher_kind)).toBeNull();
    expect(MONITOR_COLUMNS.vouchers[0].text(off, "UTC")).toBe("Voucher");
    expect(voucherName("voucher_200")).toBe("Small Voucher");
    const t = voucherTicket(off, "America/Mexico_City", EN)!;
    expect(t.paid!.parts.map((p) => p.label)).toEqual(["Place", "Mesita"]);
    const labels = t.fields.map((f) => f.label);
    expect(labels).toContain("Place share (accrued)");
    expect(labels).toContain("Mesita share (accrued)");
    expect(labels).toContain("Prepaid capacity used");
    expect(labels.join(" ")).not.toMatch(/Your share|Mesita's share|Mesita Capital purchase|Special/);
  });

  it("Payments has no Special block, so Sell has no Special row", () => {
    expect(readSpecialPayments(undefined)).toBeNull();
    expect(readSpecialPayments(null)).toBeNull();
    expect(specialSwitchRows(null, "MXN", EN)).toEqual([]);
  });
});

describe("Special on Commerce › Sell", () => {
  const special = readSpecialPayments(BLOCK)!;

  it("reads the server's block as sent", () => {
    expect(special.capacity).toEqual({ limit_cents: 4_000_000, used_cents: 1_926_666, currency: "MXN" });
    expect(special.offers.map((o) => [o.voucher, o.your_share_cents, o.mesita_share_cents, o.left_count])).toEqual([
      ["special_small", 2_137, 17_863, 75],
      ["special_big", 21_370, 178_630, 0],
    ]);
  });

  it("lists Special Small and Special Big with the server's shares and count, and no switch", () => {
    const rows = specialSwitchRows(special, "MXN", EN);
    expect(rows.map((r) => r.name)).toEqual(["Special Small", "Special Big"]);
    expect(rows[0].status).toEqual({ label: "75 left", tone: "stock" });
    expect(rows[0].explanation).toContain("your share is MX$21.37 and Mesita's share is MX$178.63");
    expect(rows[0].explanation).toContain("pays MX$200 now and gets MX$266.66");
    expect(rows[1].status).toEqual({ label: "Sold out", tone: "stopped" });
    for (const r of rows) {
      expect(r.onToggle).toBeUndefined();
      expect(r.noFee).toBe(true);
      expect(r.feeBps).toBeNull();
    }
  });

  it("drops an offer whose two shares are not its price, rather than show it half right", () => {
    const bad = readSpecialPayments({ ...BLOCK, offers: [{ ...BLOCK.offers[0], mesita_share_cents: 17_000 }] })!;
    expect(bad.offers).toEqual([]);
  });

  it("an unread count never reads as a number", () => {
    const r = readSpecialPayments({ ...BLOCK, offers: [{ ...BLOCK.offers[0], left_count: null }] })!;
    expect(specialSwitchRows(r, "MXN", EN)[0].status).toEqual({ label: "Selling", tone: "stock" });
    expect(specialRowStatus("selling", null, null).count).toBeNull();
  });

  it("says why nothing sells: paused by Mesita, sold out, or no Mesita Capital purchase", () => {
    expect(specialRowStatus("paused", null, 12)).toMatchObject({ pill: "paused", count: null });
    expect(specialRowStatus("sold_out", null, 0)).toMatchObject({ pill: "sold_out" });
    expect(specialRowStatus("none", null, 0)).toMatchObject({ pill: "none" });
    // No Mesita Capital purchase and no live Mesita Capital: Special is not listed at all.
    expect(specialSwitchRows({ ...special, advance: "none", lines: [] }, "MXN", EN)).toEqual([]);
  });
});

describe("what a Special row says about money and sales", () => {
  const rowsOf = (over: Record<string, unknown>) => specialSwitchRows(readSpecialPayments({ ...BLOCK, ...over }), "MXN", EN);

  it("never says Mesita paid while no Mesita Capital purchase was", () => {
    expect(rowsOf({})[0].explanation).toContain("Mesita already paid you");
    expect(rowsOf({ advance: "none" })[0].explanation).not.toContain("already paid");
  });

  it("a stop outranks the count: never N left, never Sold out", () => {
    // Small has 75 left and Big 0; both read the one reason.
    for (const r of rowsOf({ stopped: "owner" })) expect([r.status, r.note]).toEqual([{ label: "Not selling", tone: "stopped" }, EN("offers.specialStoppedOwner")]);
    for (const r of rowsOf({ stopped: "mesita" })) expect([r.status, r.note]).toEqual([{ label: "Paused", tone: "paused" }, EN("offers.specialStoppedMesita")]);
    // A reason this build does not know.
    for (const r of rowsOf({ stopped: "a_new_reason" })) expect([r.status, r.note]).toEqual([{ label: "Not selling", tone: "stopped" }, EN("offers.specialStoppedOther")]);
  });
});

describe("Growth capacity on Business › Account", () => {
  it("reads its own row, and never a Mesita fee", () => {
    const special = readSpecialPayments(BLOCK)!;
    const c = creditLineCase({
      limit: { limit_cents: special.capacity!.limit_cents, outstanding_cents: special.capacity!.used_cents, fee_bps: 500 },
      lines: special.lines,
      catalog: null,
      currency: "MXN",
      agreementSigned: true,
      formatDay: (iso) => (iso ?? "").slice(0, 10),
      t: EN,
      special: true,
    });
    expect(c.line ?? "").not.toMatch(/fee/i);
    const none = creditLineCase({ limit: null, lines: [], catalog: null, currency: "MXN", agreementSigned: true, formatDay: () => "", t: EN, special: true });
    expect(none.line).toContain("Growth capacity");
  });
});

// The words the issue bans for Special, in both languages: every Special
// sentence the console says is checked.
const BANNED = /\b(loan|lend|lending|interest|repay|repayment|debt|royalty|royalties|fee|fees|commission|credit line|pr[eé]stamo|prestar|inter[eé]s|intereses|deuda|regal[ií]as?|comisi[oó]n|comisiones|l[ií]nea de cr[eé]dito|invitad[oa]s?)\b/i;

describe("Special's words", () => {
  for (const lang of CONSOLE_LANGUAGES) {
    it(`${lang}: no Special sentence says a banned word`, () => {
      const c = CONSOLE_CATALOGS[lang] as Record<string, Record<string, unknown>>;
      const texts: string[] = [];
      const walk = (v: unknown) => {
        if (typeof v === "string") texts.push(v);
        else if (v && typeof v === "object") Object.values(v).forEach(walk);
      };
      walk(c.credit.special);
      for (const [k, v] of Object.entries(c.offers)) if (k.startsWith("special")) walk(v);
      for (const k of ["specialCapacity", "requestSpecialCapacity", "requestMoreSpecialCapacity", "voucherSpecialSmall", "voucherSpecialBig"]) walk((c.commerce.label as Record<string, unknown>)[k]);
      for (const k of ["yourShare", "mesitasShare", "menuAdvanceCredit", "voucherSpecial", "voucherSpecialSmall", "voucherSpecialBig"]) walk((c.monitor.label as Record<string, unknown>)[k]);
      expect(texts.length).toBeGreaterThan(30);
      expect(texts.filter((s) => BANNED.test(s))).toEqual([]);
    });
  }
});
