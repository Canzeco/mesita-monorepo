// No amount loses its currency in any language (MESITA-5832, money). The
// console formats every amount itself (moneyLabel: MX$, US$) and passes it
// into a sentence; a translation that drops or renames the placeholder would
// print a bare number or the raw {{amount}}. So every placeholder of every
// English sentence is in each translation, and the money sentences the
// Credit and Monitor pages build keep MX$ and US$ in Spanish and Portuguese.
import { describe, expect, it } from "vitest";
import { CONSOLE_CATALOGS } from "./catalogs";
import { createConsoleI18n } from "./config";
import { CONSOLE_LANGUAGES } from "./languages";
import { creditLineCase, type CreditLineCaseInputs, type CreditLineView } from "@/lib/credit-lines";
import { rowAmount, voucherTicket, type MonitorRow } from "@/lib/monitor";

const PLURAL = /_(zero|one|two|few|many|other)$/;

/** The catalog's sentences as dotted keys, plural suffixes folded. */
function flat(node: unknown, prefix = ""): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (typeof node === "string") {
    out.set(prefix.replace(PLURAL, ""), [node]);
    return out;
  }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      for (const [key, values] of flat(v, prefix ? `${prefix}.${k}` : k)) out.set(key, [...(out.get(key) ?? []), ...values]);
    }
  }
  return out;
}

const vars = (s: string) => new Set([...s.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]));

describe("the console's catalogs", () => {
  const en = flat(CONSOLE_CATALOGS.en);
  for (const lang of CONSOLE_LANGUAGES.filter((l) => l !== "en")) {
    it(`${lang} keeps every placeholder English passes in`, () => {
      const other = flat(CONSOLE_CATALOGS[lang]);
      const missing: string[] = [];
      for (const [key, values] of en) {
        const want = new Set(values.flatMap((v) => [...vars(v)]));
        const got = new Set((other.get(key) ?? []).flatMap((v) => [...vars(v)]));
        for (const name of want) if (name !== "count" && !got.has(name)) missing.push(`${key}: {{${name}}}`);
      }
      expect(missing).toEqual([]);
    });
  }
});

const line = (over: Partial<CreditLineView>): CreditLineView => ({
  id: "l1",
  seq: 1,
  kind: "signed",
  state: "live",
  local_cents: 5_000_000,
  usd_cents: null,
  currency: "MXN",
  used_cents: 3_535_600,
  signed_at: "2026-11-01T12:00:00Z",
  decided_at: "2026-11-02T12:00:00Z",
  ended_at: null,
  decision_note: null,
  end_note: null,
  terms_version: "1",
  ...over,
}) as CreditLineView;

describe("money sentences in every language", () => {
  for (const lang of CONSOLE_LANGUAGES) {
    const t = createConsoleI18n(lang).t;
    it(`${lang}: the Credit row names MX$ and US$`, () => {
      const base: CreditLineCaseInputs = {
        limit: { limit_cents: 5_000_000, outstanding_cents: 3_535_600, fee_bps: 1000 },
        lines: [line({})],
        catalog: null,
        currency: "MXN",
        takesCards: true,
        agreementSigned: true,
        now: Date.parse("2026-12-30T00:00:00Z"),
        formatDay: (iso) => (iso ?? "").slice(0, 10),
        t,
      };
      const usage = creditLineCase(base).line;
      expect(usage).toContain("MX$35,356");
      expect(usage).toContain("MX$50,000");
      const pending = line({ id: "p", state: "pending", usd_cents: 100_000, decided_at: null });
      expect(creditLineCase({ ...base, lines: [pending], catalog: { blocked_by: null } as never }).line).toContain("US$1,000");
    });
    it(`${lang}: a voucher's bonus and a visit keep their currency`, () => {
      const row = (payload: Record<string, unknown>): MonitorRow =>
        ({ id: "00000000-0000-0000-0000-000000000001", at: "2026-12-01T12:00:00Z", currency: "USD", guest: "Ana", customer: null, links: [], payload }) as unknown as MonitorRow;
      expect(rowAmount("visits", row({ bill_cents: 10_000, tip_cents: 1_500 }), t)).toBe("US$115");
      const ticket = voucherTicket(
        row({ paid_cents: 100_000, place_share_cents: 90_000, mesita_share_cents: 10_000, credits_now_cents: 100_000, bonus_cents: 15_000, credit_line_cents: 115_000, bonus_available_at: "2026-12-01T15:00:00Z" }),
        "America/Mexico_City",
        t,
      )!;
      expect(ticket.fields.find((f) => f.label === "Bonus")?.value).toMatch(/^US\$150 · /);
      expect(ticket.paid?.total).toBe("US$1,000");
    });
  }
});
