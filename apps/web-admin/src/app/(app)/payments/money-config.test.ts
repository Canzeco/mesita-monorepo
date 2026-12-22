// WHAT THESE TESTS PREVENT (MESITA-5595): the Money card saves live config
// for every place, the buying pause included. Three ways it could write the
// wrong thing with a green "Saved" under it, none of which fails a type
// check at the call:
//
//   · a key the section does not own, or a key that did not change, rides
//     along in the payload (the server ignores an unknown key and answers 200);
//   · two operators save at once and the later one writes its stale value
//     over the earlier one's change to the same key;
//   · a 409 caused by someone saving ANOTHER config section (`updated_at` is
//     the whole row's) blocks a save nobody conflicts with.
//
// `server` stands in for admin-config-get / admin-config-update section
// `money`: a per-key merge that ignores unknown keys, refuses a stale
// `expectedUpdatedAt` with 409 `config_conflict`, and stamps every write.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { getMoneyConfig, updateMoneyConfig } from "./money-config";
import { MONEY_KEYS, moneyChanges, type MoneyConfig } from "./money-rules";

const mockInvoke = vi.mocked(efInvoke);

const STORED: MoneyConfig = {
  buying_paused: false,
  guest_pay_window_minutes: 5,
  express_wallets: ["apple_pay", "google_pay"],
  guest_grace_seconds: 180,
  waiter_grace_seconds: 60,
  closure_report_guests: 3,
  closure_report_days: 30,
};
const LIMITS = {
  guest_pay_window_minutes: { min: 5, max: 120 },
  guest_grace_seconds: { min: 5, max: 600 },
  waiter_grace_seconds: { min: 5, max: 600 },
  closure_report_guests: { min: 1, max: 50 },
  closure_report_days: { min: 1, max: 365 },
};

type Call = { fn: string; body: Record<string, unknown> };

function server(start: MoneyConfig = STORED) {
  const state = { config: { ...start } as Record<string, unknown>, stamp: 0, calls: [] as Call[], beforeNextWrite: null as null | (() => void) };
  const updatedAt = () => `stamp-${state.stamp}`;
  mockInvoke.mockImplementation(async (fn: string, raw: unknown) => {
    const body = raw as Record<string, unknown>;
    state.calls.push({ fn, body });
    if (fn === "admin-config-get") {
      return { ok: true, status: 200, data: { config: { ...state.config }, updatedAt: updatedAt(), limits: LIMITS, fx: [] } } as never;
    }
    const hook = state.beforeNextWrite;
    state.beforeNextWrite = null;
    hook?.();
    const sent = body.config as Record<string, unknown>;
    if (typeof sent.guest_pay_window_minutes === "number" && (sent.guest_pay_window_minutes < 5 || sent.guest_pay_window_minutes > 120)) {
      return { ok: false, status: 400, code: null, fn, error: "guest_pay_window_minutes must be an integer 5-120", data: null } as never;
    }
    if (body.expectedUpdatedAt !== updatedAt()) {
      return { ok: false, status: 409, code: "config_conflict", fn, error: "Config changed, reload", data: null } as never;
    }
    for (const k of MONEY_KEYS) if (Object.hasOwn(sent, k)) state.config[k] = sent[k];
    state.stamp++;
    return { ok: true, status: 200, data: { config: { ...state.config }, updatedAt: updatedAt(), limits: LIMITS } } as never;
  });
  /** Someone else's save landing: of this section's keys, or of another section. */
  const otherSave = (patch: Partial<MoneyConfig> = {}) => {
    Object.assign(state.config, patch);
    state.stamp++;
  };
  return { state, otherSave, writes: () => state.calls.filter((c) => c.fn === "admin-config-update") };
}

beforeEach(() => {
  mockInvoke.mockReset();
});

describe("the Money card's save", () => {
  it("sends the keys that changed, the section and the stamp the page loaded, and nothing else", async () => {
    const s = server();
    const draft: MoneyConfig = { ...STORED, buying_paused: true, express_wallets: ["apple_pay"] };
    const r = await updateMoneyConfig(moneyChanges(draft, STORED), "stamp-0", STORED);
    expect(r.ok).toBe(true);
    expect(s.writes()).toEqual([
      {
        fn: "admin-config-update",
        body: { section: "money", config: { buying_paused: true, express_wallets: ["apple_pay"] }, expectedUpdatedAt: "stamp-0" },
      },
    ]);
    expect(s.state.config).toEqual(draft);
  });

  it("never sends a key the section does not own, and sends nothing at all when nothing changed", async () => {
    const s = server();
    const stray = { waiter_grace_seconds: 30, sending_live: false, guest_grace_second: 30 } as Partial<MoneyConfig>;
    await updateMoneyConfig(stray, "stamp-0", STORED);
    expect(s.writes()[0].body.config).toEqual({ waiter_grace_seconds: 30 });

    const none = await updateMoneyConfig(moneyChanges(STORED, STORED), "stamp-1", STORED);
    expect(none.ok).toBe(false);
    expect(s.writes()).toHaveLength(1);
  });

  it("shows the server's refusal in its own words and stores nothing", async () => {
    const s = server();
    const r = await updateMoneyConfig({ guest_pay_window_minutes: 121 }, "stamp-0", STORED);
    expect(r).toEqual({ ok: false, error: "guest_pay_window_minutes must be an integer 5-120", code: null, status: 400 });
    expect(s.state.config).toEqual(STORED);
  });

  it("two saves at once on the same key: the later one is refused with the code and does not write over the first", async () => {
    // Both pages loaded the wallets as [apple, google]. Operator A turns
    // express pay off; operator B's save, sent a moment later from the stale
    // page, would put Google Pay back.
    const s = server();
    s.state.beforeNextWrite = () => s.otherSave({ express_wallets: [] });
    const stale = await updateMoneyConfig({ express_wallets: ["google_pay"], guest_grace_seconds: 30 }, "stamp-0", STORED);
    expect(stale).toMatchObject({ ok: false, code: "config_conflict", status: 409 });
    expect(s.state.config).toEqual({ ...STORED, express_wallets: [] });
    // One write was tried; after the fresh read showed the key had moved, none.
    expect(s.writes()).toHaveLength(1);
  });

  it("a 409 from a save that touched none of its keys is retried once on the fresh stamp, and both saves stand", async () => {
    const s = server();
    // Another section's save (the row's updated_at moves) and another money key.
    s.state.beforeNextWrite = () => s.otherSave({ guest_pay_window_minutes: 30 });
    const r = await updateMoneyConfig({ buying_paused: true }, "stamp-0", STORED);
    expect(r.ok).toBe(true);
    expect(s.writes().map((c) => c.body.expectedUpdatedAt)).toEqual(["stamp-0", "stamp-1"]);
    expect(s.state.config).toEqual({ ...STORED, buying_paused: true, guest_pay_window_minutes: 30 });
    if (r.ok) expect(r.config.guest_pay_window_minutes).toBe(30);
  });

  it("the same wallets stored in another order are unchanged: nothing to send, and not a conflict on the re-read", async () => {
    // MESITA-5657. No writer stores [google, apple] today; a row that held it
    // must not read as an edit the operator never made, nor block their save.
    const swapped: MoneyConfig = { ...STORED, express_wallets: ["google_pay", "apple_pay"] };
    expect(moneyChanges(STORED, swapped)).toEqual({});
    expect(moneyChanges(swapped, STORED)).toEqual({});
    // A real change of the set is still one, either way round.
    expect(moneyChanges({ ...STORED, express_wallets: ["google_pay"] }, swapped)).toEqual({ express_wallets: ["google_pay"] });
    expect(moneyChanges({ ...STORED, express_wallets: [] }, swapped)).toEqual({ express_wallets: [] });
    expect(moneyChanges(swapped, { ...STORED, express_wallets: ["apple_pay"] })).toEqual({ express_wallets: swapped.express_wallets });

    // The page loaded [apple, google]; the row holds the same two the other
    // way round, and another section's save moved the stamp. The wallets save
    // is retried on the fresh stamp and lands.
    const s = server(swapped);
    s.state.beforeNextWrite = () => s.otherSave();
    const r = await updateMoneyConfig({ express_wallets: ["apple_pay"] }, "stamp-0", STORED);
    expect(r.ok).toBe(true);
    expect(s.writes().map((c) => c.body.expectedUpdatedAt)).toEqual(["stamp-0", "stamp-1"]);
    expect(s.state.config.express_wallets).toEqual(["apple_pay"]);
    // One re-read, on the 409 and nowhere else.
    expect(s.state.calls.filter((c) => c.fn === "admin-config-get")).toHaveLength(1);
  });

  it("a save that meets no conflict reads nothing", async () => {
    const s = server();
    const r = await updateMoneyConfig({ buying_paused: true, guest_pay_window_minutes: 30, guest_grace_seconds: 60 }, "stamp-0", STORED);
    expect(r.ok).toBe(true);
    expect(s.state.calls.map((c) => c.fn)).toEqual(["admin-config-update"]);
    expect(s.state.config).toEqual({ ...STORED, buying_paused: true, guest_pay_window_minutes: 30, guest_grace_seconds: 60 });
  });

  it("a second 409 in a row is a conflict, never a loop", async () => {
    const s = server();
    s.state.beforeNextWrite = () => {
      s.otherSave();
      // The retry is raced too.
      queueMicrotask(() => (s.state.beforeNextWrite = () => s.otherSave()));
    };
    const r = await updateMoneyConfig({ buying_paused: true }, "stamp-0", STORED);
    expect(r).toMatchObject({ ok: false, code: "config_conflict" });
    expect(s.writes()).toHaveLength(2);
    expect(s.state.config.buying_paused).toBe(false);
  });
});

describe("the Money card's read", () => {
  it("carries the server's ranges and rates, and null for either when an older server sends none", async () => {
    server();
    const r = await getMoneyConfig();
    expect(r).toMatchObject({ ok: true, config: STORED, updatedAt: "stamp-0", limits: LIMITS, fx: [] });

    mockInvoke.mockResolvedValueOnce({ ok: true, status: 200, data: { config: STORED, updatedAt: "stamp-0" } } as never);
    const old = await getMoneyConfig();
    expect(old).toMatchObject({ ok: true, limits: null, fx: null });
  });
});
