// People › Referrals' one write (MESITA-5755): Deactivate turns a code off for
// good and the checkout refuses it from then on. The call must name exactly
// the code confirmed, and the page must show that code, and only that code,
// as deactivated afterwards; a wrong answer switches off a partner's live code.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { deactivatePartnerCode, type AdminPartner } from "./actions";
import { withCodeDeactivated } from "./partners";

const mockInvoke = vi.mocked(efInvoke);

const code = (id: string, status: "active" | "expired" | "deactivated" = "active") => ({
  id,
  code: id.toUpperCase(),
  status,
  created_at: "2026-11-01T00:00:00Z",
  expires_at: "2027-11-01T00:00:00Z",
  deactivated_at: null,
  deactivated_by: null,
  purchases: 0,
  totals: [],
});

const partner = (id: string, codes: AdminPartner["codes"]): AdminPartner => ({
  id,
  consumer_id: null,
  name: id,
  stripe_status: "ready",
  deactivated_at: null,
  created_at: "2026-11-01T00:00:00Z",
  codes,
  purchases: 0,
  totals: [],
});

describe("deactivatePartnerCode", () => {
  beforeEach(() => mockInvoke.mockReset());

  it("sends only the confirmed code's id to admin-partner-code-deactivate", async () => {
    mockInvoke.mockResolvedValue({ ok: true, data: { deactivated_at: "2026-12-05T12:00:00Z" } } as never);
    const res = await deactivatePartnerCode("code-a");
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith("admin-partner-code-deactivate", { code_id: "code-a" });
    expect(res).toEqual({ ok: true, deactivated_at: "2026-12-05T12:00:00Z" });
  });

  it("passes a refusal through, so the confirm stays open with the error", async () => {
    mockInvoke.mockResolvedValue({ ok: false, error: "No partner code has that id." } as never);
    expect(await deactivatePartnerCode("code-a")).toEqual({ ok: false, error: "No partner code has that id." });
  });
});

describe("withCodeDeactivated", () => {
  it("marks that code deactivated and leaves every other code as it was", () => {
    const before = [partner("ana", [code("a"), code("old", "expired")]), partner("luis", [code("b")])];
    const after = withCodeDeactivated(before, "a", "2026-12-05T12:00:00Z");
    expect(after[0].codes[0]).toMatchObject({ id: "a", status: "deactivated", deactivated_at: "2026-12-05T12:00:00Z", deactivated_by: "admin" });
    expect(after[0].codes[1]).toEqual(before[0].codes[1]);
    expect(after[1]).toBe(before[1]);
  });
});
