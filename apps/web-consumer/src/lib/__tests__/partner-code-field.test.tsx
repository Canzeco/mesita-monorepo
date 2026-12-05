// @vitest-environment happy-dom
//
// MESITA-5761 (money): the partner code field's state. A typed code keeps
// Pay off until the check answers ok; only then is the total discounted; a
// late answer for an older code never discounts a newer one (the concurrent
// case); a code the start refuses turns Pay off again.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PartnerCodeAnswer } from "@/lib/api/partner-code";

const NOT_FOUND = { en: "This code doesn't exist", es: "Este código no existe" };
const EXPIRED = { en: "This code has expired", es: "Este código ya expiró" };

type Pending = { code: string; resolve: (a: PartnerCodeAnswer) => void };
const pending: Pending[] = [];
let codesOn = true;

vi.mock("@/lib/supabase/browser", () => ({
  useLazyBrowserSupabase: () => getClient,
}));
const fakeSupabase = {} as SupabaseClient;
function getClient() {
  return fakeSupabase;
}

vi.mock("@/lib/api/partner-code", async (orig) => {
  const real = await orig<typeof import("@/lib/api/partner-code")>();
  return {
    ...real,
    apiPartnerCodesOn: vi.fn(async () => codesOn),
    apiPartnerCodeCheck: vi.fn(
      (_c: SupabaseClient, input: { code: string }) =>
        new Promise<PartnerCodeAnswer>((resolve) => pending.push({ code: input.code, resolve })),
    ),
  };
});

// Imported after the mocks so the hook reads them.
const { usePartnerCode } = await import("@/components/consumer/PartnerCodeField");
type State = ReturnType<typeof usePartnerCode>;

describe("the field's state", () => {
  let root: Root;
  let el: HTMLDivElement;
  let state: State;

  function Probe() {
    state = usePartnerCode({ enabled: true, placeId: "p1" });
    return null;
  }

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    pending.length = 0;
    codesOn = true;
    el = document.createElement("div");
    root = createRoot(el);
    await act(async () => root.render(<Probe />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  const type = async (text: string) => {
    await act(async () => state.setText(text));
  };
  const pause = async () => {
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
  };
  const answer = async (i: number, a: PartnerCodeAnswer) => {
    await act(async () => pending[i]!.resolve(a));
  };

  it("an empty field is the list price and Pay on", () => {
    expect(state.on).toBe(true);
    expect(state.blocking).toBe(false);
    expect(state.charge(10900)).toBe(10900);
  });

  it("a typed code keeps Pay off until the check says ok; then the total is discounted", async () => {
    await type("mesa2026");
    expect(state.text).toBe("MESA2026");
    expect(state.blocking).toBe(true);
    expect(state.charge(10900)).toBe(10900);
    await pause();
    expect(pending.map((p) => p.code)).toEqual(["MESA2026"]);
    await answer(0, { status: "ok", code: "MESA2026", discountPercent: 10 });
    expect(state.blocking).toBe(false);
    expect(state.applied).toEqual({ code: "MESA2026", discountPercent: 10 });
    expect(state.charge(10900)).toBe(9810);
    // Cleared: the list price again, nothing applied.
    await type("");
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(false);
    expect(state.charge(10900)).toBe(10900);
  });

  it("a typo stays refused and Pay stays off", async () => {
    await type("MESA2062");
    await pause();
    await answer(0, { status: "not_found", message: NOT_FOUND });
    expect(state.blocking).toBe(true);
    expect(state.applied).toBeNull();
    expect(state.charge(10900)).toBe(10900);
    expect(state.checked?.answer).toEqual({ status: "not_found", message: NOT_FOUND });
  });

  it("a late ok for an older code never discounts the newer one (concurrent checks)", async () => {
    await type("GOODCODE");
    await pause();
    await type("BADCODE1");
    await pause();
    expect(pending.map((p) => p.code)).toEqual(["GOODCODE", "BADCODE1"]);
    await answer(1, { status: "not_found", message: NOT_FOUND });
    // The older check lands last and says ok: it is dropped.
    await answer(0, { status: "ok", code: "GOODCODE", discountPercent: 10 });
    expect(state.text).toBe("BADCODE1");
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.charge(10900)).toBe(10900);
  });

  it("an ok code edited after the check is unchecked again", async () => {
    await type("MESA2026");
    await pause();
    await answer(0, { status: "ok", code: "MESA2026", discountPercent: 10 });
    await type("MESA20267");
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.charge(10900)).toBe(10900);
  });

  it("a code the start refuses is shown refused and Pay goes off", async () => {
    await type("MESA2026");
    await pause();
    await answer(0, { status: "ok", code: "MESA2026", discountPercent: 10 });
    await act(async () => state.refuse("expired", EXPIRED));
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.checked?.answer).toEqual({ status: "expired", message: EXPIRED });
  });

  it("partner codes off: no field, nothing blocks, no discount", async () => {
    codesOn = false;
    await act(async () => root.unmount());
    root = createRoot(el);
    await act(async () => root.render(<Probe />));
    await type("MESA2026");
    await pause();
    expect(state.on).toBe(false);
    expect(pending).toHaveLength(0);
    expect(state.blocking).toBe(false);
    expect(state.charge(10900)).toBe(10900);
  });
});
