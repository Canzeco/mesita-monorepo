// MESITA-5849, legal path: a balance limit request names the version of the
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
    for (const shown of ["balance-2026-12", "balance-2027-01"]) {
      const r = await requestCreditLine("p1", "11111111-1111-4111-8111-111111111111", 100_000, shown);
      expect(calls.at(-1)).toEqual({
        fn: "business-credit-line-request",
        body: { place_id: "p1", request_id: "11111111-1111-4111-8111-111111111111", usd_cents: 100_000, terms_version: shown },
      });
      expect(r.ok && r.data.terms_version).toBe(shown);
    }
  });
});
