import { describe, expect, it, vi } from "vitest";
import { DROPPED, type NamedPart, planSave, runSave } from "./save-run";

// MESITA-7452: one Save per page writes several live settings in a row. These
// pin what could lose data or leave a stop unsaved.

const part = (name: string, over: Partial<NamedPart> = {}): NamedPart => ({
  name,
  dirty: true,
  save: vi.fn(async () => ({ ok: true as const })),
  discard: () => {},
  ...over,
});

describe("a page's one Save", () => {
  it("writes only what changed, in order", async () => {
    const calls: string[] = [];
    const p = (name: string, over: Partial<NamedPart> = {}) =>
      part(name, { save: async () => (calls.push(name), { ok: true }), ...over });
    const parts = [p("a"), p("b", { dirty: false }), p("c"), p("d", { dirty: false, due: true })];
    expect(await runSave(() => parts)).toEqual({ saved: ["a", "c", "d"], error: null });
    expect(calls).toEqual(["a", "c", "d"]);
  });

  it("stops at the first refusal and names what was saved and what was not", async () => {
    const last = part("c");
    const parts = [part("a"), part("b", { save: async () => ({ ok: false, error: "too high" }) }), last];
    expect(await runSave(() => parts)).toEqual({ saved: ["a"], error: "Saved: a. Not saved: b: too high" });
    expect(last.save).not.toHaveBeenCalled();
  });

  it("turns a thrown save into a refusal", async () => {
    const r = await runSave(() => [part("a", { save: () => Promise.reject(new Error("offline")) })]);
    expect(r).toEqual({ saved: [], error: `a: ${DROPPED}` });
  });

  it("never writes a part whose live values did not load (MESITA-737)", async () => {
    const p = part("a", { blocked: true });
    expect(await runSave(() => [p])).toEqual({ saved: [], error: null });
    expect(p.save).not.toHaveBeenCalled();
  });

  it("writes nothing when a part is wrong, except a stop, which always goes first", async () => {
    const ok = part("numbers");
    const wrong = part("phone", { problem: "Write a phone number." });
    expect((await runSave(() => [ok, wrong])).saved).toEqual([]);
    expect(ok.save).not.toHaveBeenCalled();

    const stop = part("stop", { first: true });
    const r = await runSave(() => [ok, wrong, stop]);
    expect(r).toEqual({ saved: ["stop"], error: "Saved: stop. Not saved: phone: Write a phone number." });
    expect(planSave([ok, stop]).run.map((p) => p.name)).toEqual(["stop", "numbers"]);
  });

  it("reads each part again before saving it, so it sends the stamp the one before wrote", async () => {
    let stamp = "1";
    const sent: string[] = [];
    const read = () => {
      const held = stamp;
      return ["a", "b"].map((name) =>
        part(name, { save: async () => (sent.push(held), (stamp = `${Number(held) + 1}`), { ok: true }) }));
    };
    await runSave(read);
    expect(sent).toEqual(["1", "2"]);
  });
});
