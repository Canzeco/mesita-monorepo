// @vitest-environment happy-dom
//
// MESITA-5761 (money): the partner code field's state. A typed code keeps
// Pay off until the check answers ok; only then is the total discounted, to
// the server's own charge for each amount (MESITA-5894); a late answer for
// an older code never discounts a newer one (the concurrent case); a code
// the start refuses turns Pay off again; codes turned off between the check
// and Pay never leave a discounted button over a full-price Checkout; text
// shorter than a code is never sent; a limit asks again after retry_at.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PartnerCodeAnswer } from "@/lib/api/partner-code";

const NOT_FOUND = { en: "This code doesn't exist", es: "Este código no existe" };
const EXPIRED = { en: "This code has expired", es: "Este código ya expiró" };

type Pending = { code: string; listCents: readonly number[]; resolve: (a: PartnerCodeAnswer) => void };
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
      (_c: SupabaseClient, input: { code: string; listCents: readonly number[] }) =>
        new Promise<PartnerCodeAnswer>((resolve) =>
          pending.push({ code: input.code, listCents: input.listCents, resolve }),
        ),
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

  let amounts: number[] = [10900, 99900];
  function Probe() {
    state = usePartnerCode({ enabled: true, placeId: "p1", listCents: amounts });
    return null;
  }

  /** The server's answer for a good code: its own charge for each amount,
   *  deliberately not a percent this screen could compute itself. */
  const ok = (code: string, prices: Array<[number, number]> = [[10900, 9810], [99900, 89910]]): PartnerCodeAnswer => ({
    status: "ok",
    code,
    discountPercent: 10,
    prices: new Map(prices),
  });

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    pending.length = 0;
    codesOn = true;
    amounts = [10900, 99900];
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
    expect(pending[0]!.listCents).toEqual([10900, 99900]);
    await answer(0, ok("MESA2026"));
    expect(state.blocking).toBe(false);
    expect(state.applied).toEqual({ code: "MESA2026", discountPercent: 10 });
    expect(state.charge(10900)).toBe(9810);
    expect(state.charge(99900)).toBe(89910);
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
    expect(state.checked?.answer).toMatchObject({ status: "not_found", message: NOT_FOUND });
  });

  it("a late ok for an older code never discounts the newer one (concurrent checks)", async () => {
    await type("GOODCODE");
    await pause();
    await type("BADCODE1");
    await pause();
    expect(pending.map((p) => p.code)).toEqual(["GOODCODE", "BADCODE1"]);
    await answer(1, { status: "not_found", message: NOT_FOUND });
    // The older check lands last and says ok: it is dropped.
    await answer(0, ok("GOODCODE"));
    expect(state.text).toBe("BADCODE1");
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.charge(10900)).toBe(10900);
  });

  it("an ok code edited after the check is unchecked again", async () => {
    await type("MESA2026");
    await pause();
    await answer(0, ok("MESA2026"));
    await type("MESA20267");
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.charge(10900)).toBe(10900);
  });

  it("a code the start refuses is shown refused and Pay goes off", async () => {
    await type("MESA2026");
    await pause();
    await answer(0, ok("MESA2026"));
    await act(async () => state.refuse("expired", EXPIRED));
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.checked?.answer).toMatchObject({ status: "expired", message: EXPIRED });
  });

  it("money: codes turned off between the check and Pay: the button never shows a total Checkout won't charge", async () => {
    await type("MESA2026");
    await pause();
    await answer(0, ok("MESA2026"));
    expect(state.charge(10900)).toBe(9810);
    // The start answers partner_codes_off: nothing opened; Pay goes off.
    const OFF = { en: "Partner codes aren't available right now", es: "No disponibles" };
    await act(async () => state.refuse("partner_codes_off", OFF));
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.charge(10900)).toBe(10900);
    // The guest clears the code: Pay is on at the list price, which is what the start charges.
    await type("");
    expect(state.blocking).toBe(false);
    expect(state.charge(10900)).toBe(10900);
  });

  it("new amounts on the screen ask the server again before a discount shows for them", async () => {
    await type("MESA2026");
    await pause();
    await answer(0, ok("MESA2026"));
    amounts = [10900, 99900, 19900];
    await act(async () => root.render(<Probe />));
    expect(state.applied).toBeNull();
    expect(state.blocking).toBe(true);
    expect(state.charge(19900)).toBe(19900);
    await pause();
    expect(pending[1]!.listCents).toEqual([10900, 19900, 99900]);
    await answer(1, ok("MESA2026", [[10900, 9810], [19900, 17910], [99900, 89910]]));
    expect(state.charge(19900)).toBe(17910);
    expect(state.blocking).toBe(false);
  });

  it("text shorter than a code is never sent; leaving the field says it doesn't exist", async () => {
    await type("MES");
    await pause();
    expect(pending).toHaveLength(0);
    expect(state.blocking).toBe(true);
    await act(async () => state.checkNow());
    expect(pending).toHaveLength(0);
    expect(state.checked?.answer).toMatchObject({ status: "not_found" });
    await type("straße");
    await pause();
    expect(pending).toHaveLength(0); // a non-ASCII word is never sent
  });

  it("too many tries: the field asks again by itself once retry_at has passed", async () => {
    vi.setSystemTime(Date.parse("2026-12-05T12:00:00Z"));
    await type("MESA2026");
    await pause();
    await answer(0, { status: "limit", message: null, retryAt: Date.parse("2026-12-05T12:10:00Z") });
    expect(state.blocking).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(5 * 60 * 1000);
    });
    expect(pending).toHaveLength(1);
    await act(async () => {
      vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
    });
    expect(pending.map((p) => p.code)).toEqual(["MESA2026", "MESA2026"]);
    await answer(1, ok("MESA2026"));
    expect(state.applied).toEqual({ code: "MESA2026", discountPercent: 10 });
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
