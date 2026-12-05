// MESITA-5761 (money): a partner code at the two checkouts. The screen shows
// the discounted total only for a code the check answered ok, and that total
// is the server's own charge for the amount (MESITA-5894: no copy of the
// rounding here); a typed code not yet good keeps Pay off; a late answer for
// an older code never discounts a newer one (the concurrent case); the
// starts send only an applied code and bring a refused one back, including
// partner_codes_off when codes were turned off after the field showed.
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { EFError } from "@/lib/api/_invoke";
import {
  apiPartnerCodeCheck,
  apiPartnerCodesOn,
  couldBeCode,
  normalizeTypedCode,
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

const PRICES = [
  { list_cents: 10900, charge_cents: 9810 },
  { list_cents: 99900, charge_cents: 89910 },
];

describe("the check", () => {
  it("sends the code in capitals, the place and the list amounts, and reads the server's charge for each", async () => {
    const { calls, client } = fakeClient(() => ({
      data: { ok: true, code: "ok", partner_code: "MESA2026", discount_percent: 10, prices: PRICES },
    }));
    const answer = await apiPartnerCodeCheck(client, { code: " mesa2026 ", placeId: "p1", listCents: [10900, 99900, 10900] });
    expect(answer).toMatchObject({ status: "ok", code: "MESA2026", discountPercent: 10 });
    if (answer.status !== "ok") throw new Error("ok");
    expect(answer.prices.get(10900)).toBe(9810);
    expect(answer.prices.get(99900)).toBe(89910);
    expect(calls).toEqual([
      { fn: "consumer-partner-code-check", body: { code: "MESA2026", list_cents: [10900, 99900], place_id: "p1" } },
    ]);
  });

  it("an ok without the server's charge for an amount the screen shows is never a discount", async () => {
    const check = (data: unknown) =>
      apiPartnerCodeCheck(fakeClient(() => ({ data })).client, { code: "MESA2026", listCents: [10900, 99900] });
    const ok = { ok: true, partner_code: "MESA2026", discount_percent: 10 };
    expect(await check({ ...ok, prices: [PRICES[0]] })).toEqual({ status: "error" });
    expect(await check({ ...ok })).toEqual({ status: "error" });
    expect(await check({ ...ok, prices: [PRICES[0], { list_cents: 99900, charge_cents: 100000 }] })).toEqual({
      status: "error",
    });
    expect(await check({ ...ok, prices: [PRICES[0], { list_cents: 99900, charge_cents: 1.5 }] })).toEqual({
      status: "error",
    });
  });

  it("reads each refusal with its sentence, the limit from a 429 with its retry time, and a failure as error", async () => {
    const check = (data: unknown, status = 200) =>
      apiPartnerCodeCheck(fakeClient(() => ({ status, data })).client, { code: "TYPO", listCents: [10900] });
    expect(await check({ ok: false, code: "not_found", error: NOT_FOUND.en, message: NOT_FOUND })).toMatchObject({
      status: "not_found",
      message: NOT_FOUND,
    });
    expect(await check({ ok: false, code: "expired", error: EXPIRED.en, message: EXPIRED })).toMatchObject({
      status: "expired",
      message: EXPIRED,
    });
    expect(await check({ ok: false, code: "own_code", error: "x" })).toMatchObject({ status: "own_code", message: null });
    expect(
      await check(
        {
          ok: false,
          code: "limit",
          retry_at: "2026-12-06T12:00:00+00:00",
          error: "Too many",
          message: { en: "Too many", es: "Demasiados" },
        },
        429,
      ),
    ).toMatchObject({ status: "limit", retryAt: Date.parse("2026-12-06T12:00:00Z") });
    expect(await check({ ok: false, error: "boom" }, 500)).toEqual({ status: "error" });
    // An ok without a sane percent is never a discount.
    expect(await check({ ok: true, partner_code: "MESA2026", prices: [PRICES[0]] })).toEqual({ status: "error" });
    expect(
      await check({ ok: true, partner_code: "MESA2026", discount_percent: 100, prices: [PRICES[0]] }),
    ).toEqual({ status: "error" });
  });

  it("decides the field with the check's light probe, never a partners read", async () => {
    const on = (status: number, data: unknown) => {
      const f = fakeClient(() => ({ status, data }));
      return apiPartnerCodesOn(f.client).then((yes) => ({ yes, calls: f.calls }));
    };
    const yes = await on(200, { ok: true, on: true });
    expect(yes.yes).toBe(true);
    expect(yes.calls).toEqual([{ fn: "consumer-partner-code-check", body: { probe: true } }]);
    expect((await on(404, { ok: false, code: "not_available", error: "off" })).yes).toBe(false);
    expect((await on(500, { ok: false, error: "boom" })).yes).toBe(false);
  });

  it("only text that could be a code is sent; only ASCII letters change case", () => {
    expect(couldBeCode("MES")).toBe(false);
    expect(couldBeCode("MESA")).toBe(true);
    expect(couldBeCode("MESA 26")).toBe(false);
    expect(couldBeCode("A".repeat(16))).toBe(false);
    expect(couldBeCode("straße")).toBe(false);
    expect(normalizeTypedCode(" straße ")).toBe("STRAßE");
    expect(normalizeTypedCode("mesa2026")).toBe("MESA2026");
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

  it("codes turned off after the field showed: the start's partner_codes_off is the field's word", async () => {
    const OFF = { en: "Partner codes aren't available right now", es: "Los códigos de partner no están disponibles ahora" };
    const { client } = fakeClient(() => ({
      data: { ok: false, code: "partner_codes_off", error: OFF.en, message: OFF },
    }));
    const answer = await apiStartPlaceCreate(client, {
      googlePlaceId: "ChIJ",
      returnUrl: "https://mesita.ai/search/add/done",
      partnerCode: "MESA2026",
    });
    if (answer.kind !== "refused") throw new Error("refused");
    expect(partnerStartRefusal(answer.code, answer.message)).toEqual({ status: "partner_codes_off", message: OFF });
    const thrown = new EFError(OFF.en, {
      fn: "consumer-premier-refill-start",
      code: "partner_codes_off",
      body: { ok: false, code: "partner_codes_off", error: OFF.en, message: OFF },
    });
    expect(partnerRefusalOf(thrown)).toEqual({ status: "partner_codes_off", message: OFF });
  });
});

