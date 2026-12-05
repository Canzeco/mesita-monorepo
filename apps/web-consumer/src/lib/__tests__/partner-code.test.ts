// MESITA-5761 (money): a partner code at the two checkouts. The screen shows
// the discounted total only for a code the check answered ok, with the
// server's rounding; a typed code not yet good keeps Pay off; a late answer
// for an older code never discounts a newer one (the concurrent case); the
// starts send only an applied code and bring a refused one back.
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { EFError } from "@/lib/api/_invoke";
import {
  apiPartnerCodeCheck,
  apiPartnerCodesOn,
  partnerChargeCents,
  partnerRefusalOf,
  partnerStartRefusal,
} from "@/lib/api/partner-code";
import { apiStartPlaceCreate } from "@/lib/api/place-create";
import { apiStartRefill } from "@/lib/api/boost";

type Body = Record<string, unknown>;

/** A client whose EF answers 200 with `data`, or non-2xx with `status`. */
function fakeClient(answer: (fn: string, body: Body) => { status?: number; data: unknown }) {
  const calls: Array<{ fn: string; body: Body }> = [];
  const invoke = async (target: string, opts: { body: Body }) => {
    const fn = target.split("?")[0]!;
    calls.push({ fn, body: opts.body });
    const { status = 200, data } = answer(fn, opts.body);
    if (status >= 300) {
      const context = new Response(JSON.stringify(data), { status });
      return { data: null, error: { message: "non-2xx", context } };
    }
    return { data, error: null };
  };
  const client = { functions: { invoke } } as unknown as SupabaseClient;
  return { calls, client };
}

const NOT_FOUND = { en: "This code doesn't exist", es: "Este código no existe" };
const EXPIRED = { en: "This code has expired", es: "Este código ya expiró" };

describe("the discounted total", () => {
  it("is the list minus the check's percent, rounded half up to the cent", () => {
    // Place + Pro: US$109 → US$98.10 (the acceptance line).
    expect(partnerChargeCents(10900, 10)).toBe(9810);
    expect(partnerChargeCents(99900, 10)).toBe(89910);
    // 4931.5 rounds up to 4932, as the server's partnerDiscountCents.
    expect(partnerChargeCents(49315, 10)).toBe(44383);
    expect(partnerChargeCents(100, 10)).toBe(90);
  });

  it("never discounts with a percent the check could not have sent", () => {
    for (const pct of [0, -10, 100, 150, 10.5, Number.NaN]) {
      expect(partnerChargeCents(10900, pct)).toBe(10900);
    }
    expect(partnerChargeCents(0, 10)).toBe(0);
  });
});

describe("the check", () => {
  it("sends the code in capitals and the place, and reads ok with its percent", async () => {
    const { calls, client } = fakeClient(() => ({
      data: { ok: true, code: "ok", partner_code: "MESA2026", discount_percent: 10 },
    }));
    expect(await apiPartnerCodeCheck(client, { code: " mesa2026 ", placeId: "p1" })).toEqual({
      status: "ok",
      code: "MESA2026",
      discountPercent: 10,
    });
    expect(calls).toEqual([
      { fn: "consumer-partner-code-check", body: { code: "MESA2026", place_id: "p1" } },
    ]);
  });

  it("reads each refusal with its sentence, the limit from a 429, and a failure as error", async () => {
    const check = (data: unknown, status = 200) =>
      apiPartnerCodeCheck(fakeClient(() => ({ status, data })).client, { code: "TYPO" });
    expect(await check({ ok: false, code: "not_found", error: NOT_FOUND.en, message: NOT_FOUND })).toEqual({
      status: "not_found",
      message: NOT_FOUND,
    });
    expect(await check({ ok: false, code: "expired", error: EXPIRED.en, message: EXPIRED })).toEqual({
      status: "expired",
      message: EXPIRED,
    });
    expect(await check({ ok: false, code: "own_code", error: "x" })).toEqual({ status: "own_code", message: null });
    expect(
      await check({ ok: false, code: "limit", error: "Too many", message: { en: "Too many", es: "Demasiados" } }, 429),
    ).toMatchObject({ status: "limit" });
    expect(await check({ ok: false, error: "boom" }, 500)).toEqual({ status: "error" });
    // An ok without a sane percent is never a discount.
    expect(await check({ ok: true, partner_code: "MESA2026" })).toEqual({ status: "error" });
    expect(await check({ ok: true, partner_code: "MESA2026", discount_percent: 100 })).toEqual({ status: "error" });
  });

  it("shows the field only when the partners read answers", async () => {
    const on = (status: number, data: unknown) =>
      apiPartnerCodesOn(fakeClient(() => ({ status, data })).client);
    expect(await on(200, { ok: true, partner: false, stripe_status: "none", partner_code: null })).toBe(true);
    expect(await on(404, { ok: false, code: "not_available", error: "off" })).toBe(false);
    expect(await on(500, { ok: false, error: "boom" })).toBe(false);
  });
});

describe("the starts carry only an applied code", () => {
  it("add a place: sends partner_code when given, nothing when not", async () => {
    const checkout = { ok: true, url: "https://checkout.stripe.com/c/pay/cs_1", row_id: "r1", amount_cents: 9810 };
    const a = fakeClient(() => ({ data: checkout }));
    await apiStartPlaceCreate(a.client, {
      googlePlaceId: "ChIJ",
      returnUrl: "https://mesita.ai/search/add/done",
      plan: 1,
      partnerCode: "MESA2026",
    });
    expect(a.calls[0]!.body).toMatchObject({ plan: 1, partner_code: "MESA2026" });
    const b = fakeClient(() => ({ data: checkout }));
    await apiStartPlaceCreate(b.client, {
      googlePlaceId: "ChIJ",
      returnUrl: "https://mesita.ai/search/add/done",
      partnerCode: null,
    });
    expect(b.calls[0]!.body).not.toHaveProperty("partner_code");
  });

  it("add a place: a code the start refuses comes back with its sentence", async () => {
    const { client } = fakeClient(() => ({
      data: { ok: false, code: "expired", error: EXPIRED.en, message: EXPIRED },
    }));
    const answer = await apiStartPlaceCreate(client, {
      googlePlaceId: "ChIJ",
      returnUrl: "https://mesita.ai/search/add/done",
      partnerCode: "MESA2026",
    });
    expect(answer).toEqual({ kind: "refused", code: "expired", error: EXPIRED.en, message: EXPIRED });
    if (answer.kind !== "refused") throw new Error("refused");
    expect(partnerStartRefusal(answer.code, answer.message)).toEqual({ status: "expired", message: EXPIRED });
    // Any other refusal is not the code's.
    expect(partnerStartRefusal("too_many_open", undefined)).toBeNull();
  });

  it("Upgrade: sends partner_code, and tells a refused code from a missing place", async () => {
    const { calls, client } = fakeClient(() => ({ data: { ok: true, url: "https://checkout.stripe.com/x" } }));
    await apiStartRefill(client, { placeId: "p1", tier: 1, returnUrl: "https://mesita.ai/p", partnerCode: "MESA2026" });
    expect(calls[0]!.body).toEqual({
      place_id: "p1",
      tier: 1,
      return_url: "https://mesita.ai/p",
      partner_code: "MESA2026",
    });
    const codeRefused = new EFError(NOT_FOUND.en, {
      fn: "consumer-premier-refill-start",
      code: "not_found",
      body: { ok: false, code: "not_found", error: NOT_FOUND.en, message: NOT_FOUND },
    });
    expect(partnerRefusalOf(codeRefused)).toEqual({ status: "not_found", message: NOT_FOUND });
    const placeMissing = new EFError("Place not found", {
      fn: "consumer-premier-refill-start",
      code: "not_found",
      body: { ok: false, code: "not_found", error: "Place not found" },
    });
    expect(partnerRefusalOf(placeMissing)).toBeNull();
    // MESITA-5893: the Upgrade start names the code's not-found code_not_found.
    const codeNotFound = new EFError(NOT_FOUND.en, {
      fn: "consumer-premier-refill-start",
      code: "code_not_found",
      body: { ok: false, code: "code_not_found", error: NOT_FOUND.en, message: NOT_FOUND },
    });
    expect(partnerRefusalOf(codeNotFound)).toEqual({ status: "not_found", message: NOT_FOUND });
  });
});

