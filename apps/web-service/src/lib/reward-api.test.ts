// What a wrong page would cost here: a visit or a reward written twice, or a
// card shown as counted when it was not.
import { afterEach, describe, expect, it, vi } from "vitest";
import { giveReward, scanCard } from "./reward-api";
import { rewardView } from "./reward-view";

const card = { ok: true, outcome: "full", place: { name: "Casa" }, guest: { first_name: "Ana" }, visits: 8, visits_to_fill: 8, cycle: 2, reward_line: null };
const answers = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const sent = (f: ReturnType<typeof answers>, i: number) => JSON.parse(String((f.mock.calls[i] as unknown as [string, RequestInit])[1].body));

afterEach(() => vi.unstubAllGlobals());

describe("a guest's Rewards card", () => {
  it("gives the card the scan showed, from the same phone", async () => {
    const f = answers(card);
    vi.stubGlobal("fetch", f);
    await scanCard("r1.a");
    await giveReward("r1.a", 2);
    expect(sent(f, 1)).toEqual({ code: "r1.a", cycle: 2, scanner_id: sent(f, 0).scanner_id });
    expect(sent(f, 0).scanner_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("offers Given on a full card only", async () => {
    for (const outcome of ["counted", "filled", "already_today", "full", "paused", "redeemed", "already_given"]) {
      vi.stubGlobal("fetch", answers({ ...card, outcome }));
      expect(rewardView(await scanCard("r1.a"))?.button).toBe(outcome === "filled" || outcome === "full" ? "given" : null);
    }
  });

  it("never reads a fault or an unknown answer as counted", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await scanCard("r1.a")).toEqual({ kind: "offline" });
    vi.stubGlobal("fetch", answers({ ok: false, error: "x", request_id: "1" }, 500));
    expect(rewardView(await scanCard("r1.a"))).toMatchObject({ box: "plain", button: "again" });
    vi.stubGlobal("fetch", answers({ ...card, outcome: "something_new" }));
    expect(await scanCard("r1.a")).toEqual({ kind: "failed" });
  });
});
