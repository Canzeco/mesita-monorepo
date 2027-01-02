// MESITA-7726: Mesita Capital on the Business console: money.
//
// What a failure here would cost: a place reading a Mesita fee on money that
// has none, anything of Mesita Capital on a page while its flag is off (the
// server then sends no `special`), or a word the product never says about it.
import { describe, expect, it } from "vitest";
import { CONSOLE_CATALOGS } from "@/i18n/catalogs";
import { createConsoleI18n } from "@/i18n/config";
import { CONSOLE_LANGUAGES } from "@/i18n/languages";
import { creditLineCase } from "@/lib/credit-lines";
import { readSpecialPayments } from "@/lib/special";

const EN = createConsoleI18n("en").t;

const BLOCK = {
  capacity: { limit_cents: 4_000_000, used_cents: 1_926_666, currency: "mxn" },
  lines: [
    { id: "l1", seq: 1, kind: "signed", state: "live", local_cents: 4_000_000, usd_cents: 200_000, currency: "MXN", used_cents: 0, signed_at: "2026-12-01T12:00:00Z", decided_at: "2026-12-02T12:00:00Z", ended_at: null, decision_note: null, end_note: null, terms_version: "special-2026-12" },
  ],
  catalog: null,
  decision: null,
};

describe("the server's block", () => {
  it("reads as sent, and is null while the flag is off", () => {
    expect(readSpecialPayments(BLOCK)!.capacity).toEqual({ limit_cents: 4_000_000, used_cents: 1_926_666, currency: "MXN" });
    expect(readSpecialPayments(undefined)).toBeNull();
    expect(readSpecialPayments(null)).toBeNull();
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

// The words the issue bans for Mesita Capital, in both languages: every
// sentence the console says is checked.
const BANNED = /\b(loan|lend|lending|interest|repay|repayment|debt|royalty|royalties|fee|fees|commission|credit line|pr[eé]stamo|prestar|inter[eé]s|intereses|deuda|regal[ií]as?|comisi[oó]n|comisiones|l[ií]nea de cr[eé]dito|invitad[oa]s?)\b/i;

describe("Mesita Capital's words", () => {
  for (const lang of CONSOLE_LANGUAGES) {
    it(`${lang}: no sentence says a banned word`, () => {
      const c = CONSOLE_CATALOGS[lang] as Record<string, Record<string, unknown>>;
      const texts: string[] = [];
      const walk = (v: unknown) => {
        if (typeof v === "string") texts.push(v);
        else if (v && typeof v === "object") Object.values(v).forEach(walk);
      };
      walk(c.credit.special);
      for (const k of ["specialCapacity", "requestSpecialCapacity", "requestMoreSpecialCapacity"]) walk((c.commerce.label as Record<string, unknown>)[k]);
      expect(texts.length).toBeGreaterThan(10);
      expect(texts.filter((s) => BANNED.test(s))).toEqual([]);
    });
  }
});
