// Live config save (MESITA-5756): a limit's number saved from Security ›
// Limits must be the number the next read answers, and a save from a stale
// page must write nothing. `server` below stands in for admin-limits-list and
// admin-limit-set (MESITA-5736): it changes a row only when the sent
// updated_at is the row's own, stamps every write, and answers 409
// config_conflict otherwise.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { listLimits, setLimit, type AdminLimit } from "./actions";

const mockInvoke = vi.mocked(efInvoke);

type Row = { key: string; max: number; window_seconds: number; enabled: boolean; updated_at: string };

function server() {
  const rows: Record<string, Row> = {
    voucher_buys_per_guest_day: { key: "voucher_buys_per_guest_day", max: 10, window_seconds: 86400, enabled: true, updated_at: "2026-12-05T10:00:00.000Z" },
    sign_in_codes_per_phone_hour: { key: "sign_in_codes_per_phone_hour", max: 5, window_seconds: 3600, enabled: true, updated_at: "2026-12-05T10:00:00.000Z" },
  };
  const state = { rows, writes: 0, tick: 0 };
  mockInvoke.mockImplementation(async (fn: string, body: unknown) => {
    if (fn === "admin-limits-list") {
      const limits: AdminLimit[] = Object.values(state.rows).map((r) => ({ ...r, name: r.key, ceiling: 1000, hits_24h: 0, hits_7d: 0 }));
      return { ok: true, status: 200, data: { ok: true, limits, hits: [{ key: "sign_in_codes_per_phone_hour", at: "2026-12-05T09:00:00.000Z", subject: "ab".repeat(32) }] } };
    }
    if (fn !== "admin-limit-set") throw new Error(`unexpected ${fn}`);
    const b = body as { key: string; max?: number; enabled?: boolean; updated_at: string };
    const row = state.rows[b.key];
    if (!row || row.updated_at !== b.updated_at) {
      const data = { ok: false, code: "config_conflict", error: "The limit changed since the page read it: reload" };
      return { ok: false, status: 409, code: "config_conflict", fn, error: data.error, data };
    }
    state.writes++;
    state.tick++;
    const next: Row = {
      ...row,
      ...(b.max !== undefined ? { max: b.max } : {}),
      ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
      updated_at: new Date(Date.parse(row.updated_at) + state.tick * 1000).toISOString(),
    };
    state.rows[b.key] = next;
    return { ok: true, status: 200, data: { ok: true, limit: next, changed: true } };
  });
  return state;
}

beforeEach(() => {
  mockInvoke.mockReset();
});

describe("Settings › Etcetera saves", () => {
  it("sends the key, the number and the stamp the page read, and the next read answers the new number", async () => {
    const state = server();
    const read = await listLimits();
    if (!read.ok) throw new Error(read.error);
    const voucher = read.limits.find((l) => l.key === "voucher_buys_per_guest_day")!;

    const r = await setLimit(voucher.key, { max: 20 }, voucher.updated_at!);
    expect(r).toMatchObject({ ok: true, limit: { max: 20 } });
    expect(mockInvoke).toHaveBeenLastCalledWith("admin-limit-set", { key: voucher.key, max: 20, updated_at: voucher.updated_at });

    const again = await listLimits();
    if (!again.ok) throw new Error(again.error);
    expect(again.limits.find((l) => l.key === voucher.key)?.max).toBe(20);
    expect(again.limits.find((l) => l.key === "sign_in_codes_per_phone_hour")?.max).toBe(5);
    expect(again.hits).toHaveLength(1);
    expect(state.writes).toBe(1);
  });

  it("switches a limit off without touching its number", async () => {
    const state = server();
    const r = await setLimit("sign_in_codes_per_phone_hour", { enabled: false }, "2026-12-05T10:00:00.000Z");
    expect(r).toMatchObject({ ok: true, limit: { enabled: false, max: 5 } });
    expect(state.rows.sign_in_codes_per_phone_hour.max).toBe(5);
  });

  it("of two saves from one read, the second is a conflict and writes nothing", async () => {
    const state = server();
    const stamp = "2026-12-05T10:00:00.000Z";
    const [a, b] = await Promise.all([
      setLimit("voucher_buys_per_guest_day", { max: 20 }, stamp),
      setLimit("voucher_buys_per_guest_day", { max: 30 }, stamp),
    ]);
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ ok: false, conflict: true });
    expect(state.writes).toBe(1);
    expect(state.rows.voucher_buys_per_guest_day.max).toBe(20);
  });

  it("a refusal that is not a conflict says the server's reason and asks for no reload", async () => {
    mockInvoke.mockResolvedValue({ ok: false, status: 400, code: "bad_request", fn: "admin-limit-set", error: "max must be a whole number from 1 to 1000", data: null });
    const r = await setLimit("voucher_buys_per_guest_day", { max: 0 }, "2026-12-05T10:00:00.000Z");
    expect(r).toEqual({ ok: false, conflict: false, error: "max must be a whole number from 1 to 1000" });
  });
});
