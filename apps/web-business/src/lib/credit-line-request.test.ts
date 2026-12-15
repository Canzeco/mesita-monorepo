// MESITA-5849, legal path: a credit line request names the version of the
// terms text the dialog showed, so the server stores the line at that text
// or refuses it (terms_changed). The server side is pinned in
// supabase/functions/_shared/business/credit-line-request.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { fn: string; body: Record<string, unknown> }[] = [];
vi.mock("@/lib/supabase-ef", () => ({
  efInvoke: async (fn: string, body: Record<string, unknown>) => {
    calls.push({ fn, body });
    return { ok: true, data: { line: { id: "l1", terms_version: body.terms_version } } };
  },
}));

import { requestCreditLine } from "@/lib/api/credit";

describe("requestCreditLine", () => {
  beforeEach(() => {
    calls.length = 0;
  });
  it("sends the terms version the dialog showed, and the stored line carries it", async () => {
    for (const shown of ["credit-2026-12", "credit-2026-12-2"]) {
      const r = await requestCreditLine("p1", "11111111-1111-4111-8111-111111111111", 100_000, "2026-12-02", shown, { locations: 2 });
      expect(calls.at(-1)).toEqual({
        fn: "business-credit-line-request",
        body: {
          place_id: "p1", request_id: "11111111-1111-4111-8111-111111111111", usd_cents: 100_000, fx_date: "2026-12-02",
          terms_version: shown, questionnaire: { locations: 2 }, lang: "en",
        },
      });
      expect(r.ok && r.data.terms_version).toBe(shown);
    }
  });
  it("sends the console's language, so a refused answer reads in it (MESITA-5955)", async () => {
    await requestCreditLine("p1", "11111111-1111-4111-8111-111111111111", 100_000, "2026-12-02", "credit-2026-12", { locations: 2 }, "es-MX");
    expect(calls.at(-1)?.body.lang).toBe("es-MX");
  });
});
