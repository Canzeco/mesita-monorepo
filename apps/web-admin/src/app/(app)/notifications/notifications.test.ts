// What a push-switch save writes to the live singleton (MESITA-5728; live
// config save). `pushSwitchRows` decides which switches the page draws and in
// what state, and `updateNotification` sends exactly one switch with the stamp
// the page last saw, so a stale page is refused instead of writing over a
// newer save. A wrong answer from either turns a push on or off in production
// with a green "Saved" under it.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { getNotifications, updateNotification } from "./actions";
import { pushSwitchRows } from "./switches";

const mockInvoke = vi.mocked(efInvoke);

const KNOWN = [
  { name: "reservation_made", label: "Reservation made", default: true },
  { name: "bonus_credited", label: "Bonus credited", default: false },
];

describe("pushSwitchRows: the server's answer as the page's switches", () => {
  it("draws one row per known event type, in the server's order, with its state", () => {
    expect(pushSwitchRows({ config: { bonus_credited: false, reservation_made: true }, known: KNOWN })).toEqual([
      { name: "reservation_made", label: "Reservation made", default: true, on: true },
      { name: "bonus_credited", label: "Bonus credited", default: false, on: false },
    ]);
  });

  it("reads on only for the boolean true", () => {
    const rows = pushSwitchRows({ config: { reservation_made: "true", bonus_credited: 1 }, known: KNOWN });
    expect(rows.map((r) => r.on)).toEqual([false, false]);
  });

  it("drops a stored key the server does not list, and skips a nameless entry", () => {
    const rows = pushSwitchRows({
      config: { retired_event: true, reservation_made: true },
      known: [null, { label: "nameless" }, { name: "" }, ...KNOWN],
    });
    expect(rows.map((r) => r.name)).toEqual(["reservation_made", "bonus_credited"]);
  });

  it("leaves out the events of switched-off features", () => {
    const rows = pushSwitchRows({ config: { bid_team: true }, known: [...KNOWN, { name: "bid_team", label: "Bids", default: true }] });
    expect(rows.map((r) => r.name)).toEqual(["reservation_made", "bonus_credited"]);
  });

  it("labels an event the server gave no words by its name, and draws nothing with no list", () => {
    expect(pushSwitchRows({ config: {}, known: [{ name: "x" }] })).toEqual([
      { name: "x", label: "x", default: false, on: false },
    ]);
    expect(pushSwitchRows({ config: { bonus_credited: true } })).toEqual([]);
  });
});

describe("getNotifications: the page reads the live switches", () => {
  beforeEach(() => mockInvoke.mockReset());

  it("reads the notifications section and answers its rows and stamp", async () => {
    mockInvoke.mockResolvedValue({
      ok: true,
      status: 200,
      data: { config: { reservation_made: false, bonus_credited: false }, known: KNOWN, updatedAt: "2026-12-04T10:00:00.000Z" },
    });
    const r = await getNotifications();
    expect(mockInvoke).toHaveBeenCalledWith("admin-config-get", { section: "notifications" });
    expect(r).toEqual({
      ok: true,
      config: pushSwitchRows({ config: { reservation_made: false, bonus_credited: false }, known: KNOWN }),
      updatedAt: "2026-12-04T10:00:00.000Z",
    });
  });
});

describe("updateNotification: one switch, saved against the stamp the page last saw", () => {
  beforeEach(() => mockInvoke.mockReset());

  it("sends only that switch with expectedUpdatedAt, and answers what the server wrote", async () => {
    mockInvoke.mockResolvedValue({
      ok: true,
      status: 200,
      data: { config: { reservation_made: false, bonus_credited: false }, known: KNOWN, updatedAt: "2026-12-04T10:00:01.000Z" },
    });
    const r = await updateNotification("reservation_made", false, "2026-12-04T10:00:00.000Z");
    expect(mockInvoke).toHaveBeenCalledWith("admin-config-update", {
      section: "notifications",
      config: { reservation_made: false },
      expectedUpdatedAt: "2026-12-04T10:00:00.000Z",
    });
    expect(r.ok && r.config.find((row) => row.name === "reservation_made")?.on).toBe(false);
    expect(r.ok && r.updatedAt).toBe("2026-12-04T10:00:01.000Z");
  });

  it("a stale page gets the server's 409 as an instruction to reload", async () => {
    mockInvoke.mockResolvedValue({
      ok: false,
      status: 409,
      code: "config_conflict",
      fn: "admin-config-update",
      error: "config changed, reload",
      data: null,
    });
    const r = await updateNotification("bonus_credited", true, "2026-12-04T09:00:00.000Z");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Reload the page/);
  });

  it("a page that holds no stamp sends null, never omits it", async () => {
    mockInvoke.mockResolvedValue({
      ok: false,
      status: 409,
      code: "config_conflict",
      fn: "admin-config-update",
      error: "expectedUpdatedAt is required: reload, then save",
      data: null,
    });
    const r = await updateNotification("bonus_credited", true, null);
    expect(mockInvoke).toHaveBeenCalledWith("admin-config-update", {
      section: "notifications",
      config: { bonus_credited: true },
      expectedUpdatedAt: null,
    });
    expect(!r.ok && r.error).toMatch(/Reload the page/);
  });

  it("any other failure passes the server's words through", async () => {
    mockInvoke.mockResolvedValue({
      ok: false,
      status: 400,
      code: null,
      fn: "admin-config-update",
      error: 'unknown event type "x"',
      data: null,
    });
    const r = await updateNotification("x", true, "2026-12-04T10:00:00.000Z");
    expect(r).toEqual({ ok: false, error: 'unknown event type "x"' });
  });
});
