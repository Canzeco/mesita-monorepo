// What a flags save writes to the live singleton (MESITA-5569). `flagRows`
// decides which switches the page draws and in what position, `flagChanges`
// decides which flags a Save sends, and `updateFlags` carries the stamp the
// page last saw so two overlapping saves end in a refusal, never in the
// second one silently winning. A wrong answer from any of them flips a flag
// in production with a green "Saved" under it.

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { updateFlags } from "./actions";
import { flagChanges, type FlagRow, flagRows } from "./flags";

const mockInvoke = vi.mocked(efInvoke);

const KNOWN = [
  { name: "credit_account_document", about: "The credits agreement document.", reader: null },
  { name: "genesis_onboard", about: "The Onboard page.", reader: "the Onboard reader" },
];

const row = (name: string, on: boolean): FlagRow => ({ name, about: "", reader: null, on });

describe("flagRows: the server's answer as the page's switches", () => {
  it("draws one row per known flag, with its text, its reader and its state", () => {
    expect(flagRows({ config: { genesis_onboard: true, credit_account_document: false }, known: KNOWN })).toEqual([
      { name: "credit_account_document", about: "The credits agreement document.", reader: null, on: false },
      { name: "genesis_onboard", about: "The Onboard page.", reader: "the Onboard reader", on: true },
    ]);
  });

  it("drops a stored key the server no longer lists as a flag", () => {
    const rows = flagRows({ config: { retired_flag: true, genesis_onboard: true }, known: KNOWN });
    expect(rows.map((r) => r.name)).toEqual(["credit_account_document", "genesis_onboard"]);
    expect(rows.find((r) => r.name === "genesis_onboard")?.on).toBe(true);
  });

  it("reads on only for the boolean true: a missing key and a non-boolean are off", () => {
    const rows = flagRows({ config: { genesis_onboard: "true" }, known: KNOWN });
    expect(rows.map((r) => r.on)).toEqual([false, false]);
    expect(flagRows({ config: null, known: KNOWN }).map((r) => r.on)).toEqual([false, false]);
  });

  it("skips a known entry with no name and reads an empty reader as not wired", () => {
    const rows = flagRows({
      config: {},
      known: [null, { about: "nameless" }, { name: "" }, { name: "x", about: 3, reader: "" }],
    });
    expect(rows).toEqual([{ name: "x", about: "", reader: null, on: false }]);
  });

  it("draws nothing when the answer names no flags", () => {
    expect(flagRows({ config: { genesis_onboard: true } })).toEqual([]);
    expect(flagRows({ config: { genesis_onboard: true }, known: "all" })).toEqual([]);
  });
});

describe("flagChanges: a Save sends only the flags that moved", () => {
  const saved = [row("credit_account_document", false), row("genesis_onboard", true)];

  it("sends nothing when nothing changed", () => {
    expect(flagChanges(saved.map((r) => ({ ...r })), saved)).toEqual({});
  });

  it("sends true for a flag turned on, and leaves the other out", () => {
    const rows = [row("credit_account_document", true), row("genesis_onboard", true)];
    expect(flagChanges(rows, saved)).toEqual({ credit_account_document: true });
  });

  it("sends false for a flag turned off, and leaves the other out", () => {
    const rows = [row("credit_account_document", false), row("genesis_onboard", false)];
    expect(flagChanges(rows, saved)).toEqual({ genesis_onboard: false });
  });

  it("a flag flipped and flipped back is no change", () => {
    const rows = [row("credit_account_document", false), row("genesis_onboard", true)];
    expect(flagChanges(rows, saved)).toEqual({});
  });

  it("sends a flag the loaded rows did not hold, whatever its position", () => {
    const rows = [...saved, row("new_flag", false)];
    expect(flagChanges(rows, saved)).toEqual({ new_flag: false });
  });
});

describe("updateFlags: the save carries the stamp the page last saw", () => {
  // A block body: an arrow returning the mock would hand it to vitest as a cleanup hook.
  beforeEach(() => {
    mockInvoke.mockReset();
  });
  const loaded = [row("genesis_onboard", false)];

  it("sends the changes and expectedUpdatedAt, and answers the saved rows and the new stamp", async () => {
    mockInvoke.mockResolvedValue({
      ok: true,
      status: 200,
      data: { config: { genesis_onboard: true }, known: KNOWN, updatedAt: "2026-12-04T10:00:01.000Z" },
    });
    const r = await updateFlags({ genesis_onboard: true }, "2026-12-04T10:00:00.000Z", loaded);
    expect(mockInvoke).toHaveBeenCalledWith("admin-config-update", {
      section: "flags",
      config: { genesis_onboard: true },
      expectedUpdatedAt: "2026-12-04T10:00:00.000Z",
    });
    expect(r).toEqual({
      ok: true,
      config: flagRows({ config: { genesis_onboard: true }, known: KNOWN }),
      updatedAt: "2026-12-04T10:00:01.000Z",
    });
  });

  it("a page that holds no stamp sends expectedUpdatedAt null, and the server's 409 says to reload", async () => {
    mockInvoke.mockResolvedValue({
      ok: false,
      status: 409,
      code: "config_conflict",
      fn: "admin-config-update",
      error: "expectedUpdatedAt is required: reload, then save",
      data: null,
    });
    const r = await updateFlags({ genesis_onboard: true }, null, loaded);
    expect(mockInvoke).toHaveBeenCalledWith("admin-config-update", {
      section: "flags",
      config: { genesis_onboard: true },
      expectedUpdatedAt: null,
    });
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
  });

  it("a 409 from a page someone saved under says to reload", async () => {
    mockInvoke.mockResolvedValue({
      ok: false,
      status: 409,
      code: "config_conflict",
      fn: "admin-config-update",
      error: "config changed, reload",
      data: null,
    });
    const r = await updateFlags({ genesis_onboard: false }, "2026-12-04T10:00:00.000Z", loaded);
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
  });

  // A stand-in for the flags section: a 409 on any stamp but `stamp`, then a
  // fresh read answering `stored` (MESITA-6015).
  function flagsServer(stored: Record<string, boolean>, stamp: string) {
    mockInvoke.mockImplementation(async (fn: string, body: unknown) => {
      if (fn === "admin-config-get") {
        return { ok: true, status: 200, data: { config: stored, known: KNOWN, updatedAt: stamp } };
      }
      const b = body as { config: Record<string, boolean>; expectedUpdatedAt: string | null };
      if (b.expectedUpdatedAt !== stamp) {
        return { ok: false, status: 409, code: "config_conflict", fn, error: "config changed, reload", data: null };
      }
      return {
        ok: true,
        status: 200,
        data: { config: { ...stored, ...b.config }, known: KNOWN, updatedAt: "2026-12-04T10:00:09.000Z" },
      };
    });
  }
  const updates = () => mockInvoke.mock.calls.filter((c) => c[0] === "admin-config-update");

  it("a 409 caused by another section's save is resent once on the fresh stamp when the saved flags did not move (MESITA-6015)", async () => {
    flagsServer({ genesis_onboard: false, credit_account_document: true }, "2026-12-04T10:00:05.000Z");
    const r = await updateFlags({ genesis_onboard: true }, "2026-12-04T10:00:00.000Z", loaded);
    expect(updates()).toHaveLength(2);
    expect(updates()[1]?.[1]).toEqual({
      section: "flags",
      config: { genesis_onboard: true },
      expectedUpdatedAt: "2026-12-04T10:00:05.000Z",
    });
    expect(r).toMatchObject({ ok: true, updatedAt: "2026-12-04T10:00:09.000Z" });
  });

  it("a 409 where a saved flag moved says to reload and sends nothing more (MESITA-6015)", async () => {
    flagsServer({ genesis_onboard: true }, "2026-12-04T10:00:05.000Z");
    const r = await updateFlags({ genesis_onboard: false }, "2026-12-04T10:00:00.000Z", loaded);
    expect(r).toEqual({ ok: false, error: "Config changed, reload" });
    expect(updates()).toHaveLength(1);
  });

  it("a 409 on a page with no stamp is never resent and reads nothing (MESITA-6015)", async () => {
    flagsServer({ genesis_onboard: false }, "2026-12-04T10:00:05.000Z");
    for (const none of [null, ""]) {
      mockInvoke.mockClear();
      const r = await updateFlags({ genesis_onboard: true }, none, loaded);
      expect(r).toEqual({ ok: false, error: "Config changed, reload" });
      expect(updates()).toHaveLength(1);
      expect(mockInvoke.mock.calls.some((c) => c[0] === "admin-config-get")).toBe(false);
    }
  });

  it("any other failure passes the server's words through", async () => {
    mockInvoke.mockResolvedValue({
      ok: false,
      status: 400,
      code: null,
      fn: "admin-config-update",
      error: "genesis_onboard must be true or false",
      data: null,
    });
    const r = await updateFlags({ genesis_onboard: false }, "2026-12-04T10:00:00.000Z", loaded);
    expect(r).toEqual({ ok: false, error: "genesis_onboard must be true or false" });
  });
});
