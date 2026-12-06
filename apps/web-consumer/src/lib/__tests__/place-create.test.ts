// MESITA-5180: a new place costs a price (money). The confirm reaches
// Checkout only from a start answer that carries one; a 402 from the free
// create never creates; the return screen says only what the status says.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  apiGetPlaceCreatePricing,
  apiStartPlaceCreate,
  paymentRequiredCents,
  readPlaceCreateOptions,
  readStartAnswer,
} from "@/lib/api/place-create";
import { EFError } from "@/lib/api/_invoke";
import {
  defaultPlaceCreatePlan,
  paidConfirmStep,
  pickedPlaceCreateOption,
  placeCreateCardWords,
  placeCreateOptionRow,
  placeCreatePrice,
  placeCreateReturnUrl,
  placeCreateReadFailureView,
  placeCreateReturnView,
  pricingForPaidCard,
  RETURN_POLL_FOR_MS,
  START_REFUSED,
  START_REFUSED_ES,
  START_REFUSED_PT,
} from "@/lib/place-create";
import { getOrCreateGooglePlace } from "@/lib/use-open-google-place";

type Body = Record<string, unknown>;

/** A client whose EF answers 200 with `data`, or non-2xx with `status`. */
function fakeClient(
  answer: (fn: string, body: Body) => { status?: number; data: unknown },
) {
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

const START = "consumer-place-create-start";
const start = (data: unknown, status = 200) =>
  apiStartPlaceCreate(fakeClient(() => ({ status, data })).client, {
    googlePlaceId: "ChIJ-new",
    name: "Casa",
    returnUrl: "https://mesita.ai/search/add/done",
  });

describe("the start: every answer has one shape", () => {
  it("sends the Google id, the name and the return URL", async () => {
    const { calls, client } = fakeClient(() => ({
      data: { ok: true, exists: true, place: { id: "u1", slug: "casa" } },
    }));
    await apiStartPlaceCreate(client, {
      googlePlaceId: "ChIJ-new",
      name: " Casa ",
      returnUrl: "https://mesita.ai/search/add/done",
    });
    expect(calls).toEqual([
      {
        fn: START,
        body: {
          google_place_id: "ChIJ-new",
          name: "Casa",
          return_url: "https://mesita.ai/search/add/done",
        },
      },
    ]);
  });

  it("maps exists, checkout, free mode, refusals and a 503", async () => {
    expect(
      await start({ ok: true, exists: true, place: { id: "u1", slug: "casa" } }),
    ).toEqual({ kind: "exists", place: { id: "u1", slug: "casa" } });
    expect(
      await start({
        ok: true,
        url: "https://checkout.stripe.com/c/pay/cs_1",
        row_id: "r1",
        amount_cents: 100,
        currency: "usd",
      }),
    ).toEqual({
      kind: "checkout",
      url: "https://checkout.stripe.com/c/pay/cs_1",
      rowId: "r1",
      amountCents: 100,
    });
    expect(await start({ ok: false, code: "free_mode" })).toEqual({ kind: "free" });
    for (const code of ["sign_in", "create_off", "verdict", "too_many_open", "slow_down", "invalid"]) {
      expect(await start({ ok: false, code, error: `why ${code}` })).toEqual({
        kind: "refused",
        code,
        error: `why ${code}`,
      });
    }
    expect(
      await start({ ok: false, code: "stripe_unavailable", error: "down" }, 503),
    ).toEqual({ kind: "refused", code: "stripe_unavailable", error: "down" });
  });

  it("never reads Checkout from an answer without an https url and a row", () => {
    expect(readStartAnswer({ url: "https://x" })).toMatchObject({ kind: "refused" });
    expect(readStartAnswer({ row_id: "r1" })).toMatchObject({ kind: "refused" });
    expect(
      readStartAnswer({ url: "javascript:alert(1)", row_id: "r1" }),
    ).toMatchObject({ kind: "refused" });
    expect(readStartAnswer({ url: "http://x.test", row_id: "r1" })).toMatchObject({
      kind: "refused",
    });
    expect(readStartAnswer({})).toMatchObject({ kind: "refused" });
  });
});

describe("the confirm: Checkout only from a checkout answer", () => {
  it("goes to Checkout, opens, falls back free, or says why", () => {
    expect(
      paidConfirmStep({ kind: "checkout", url: "https://checkout.stripe.com/x", rowId: "r", amountCents: 100 }),
    ).toEqual({ go: "checkout", url: "https://checkout.stripe.com/x" });
    expect(
      paidConfirmStep({ kind: "exists", place: { id: "u1", slug: "casa" } }),
    ).toEqual({ go: "open", href: "/place/casa" });
    expect(paidConfirmStep({ kind: "free" })).toEqual({ go: "free" });
    const codes = [
      "sign_in", "create_off", "verdict", "too_many_open", "slow_down",
      "invalid", "stripe_unavailable", "network", "something_new",
    ];
    for (const code of codes) {
      const step = paidConfirmStep({ kind: "refused", code, error: null });
      expect(step.go, code).toBe("message");
      if (step.go === "message") {
        expect(step.text.length, code).toBeGreaterThan(0);
        expect(step.text.toLowerCase(), code).not.toContain("fee");
      }
    }
    // The verdict's own reason is the clearest.
    expect(
      paidConfirmStep({ kind: "refused", code: "verdict", error: "Needs 10 Google reviews." }),
    ).toMatchObject({ go: "message", text: "Needs 10 Google reviews.", retry: false });
  });

  it("formats the configured price in dollars", () => {
    expect(placeCreatePrice(100)).toBe("US$1");
    expect(placeCreatePrice(150)).toBe("US$1.50");
    expect(placeCreatePrice(10000)).toBe("US$100");
    expect(placeCreateReturnUrl("https://mesita.ai")).toBe(
      "https://mesita.ai/search/add/done",
    );
  });
});

describe("a 402 from the free create never creates", () => {
  it("rejects with the price, one create call and no follow-up read", async () => {
    const { calls, client } = fakeClient(() => ({
      status: 402,
      data: { ok: false, code: "payment_required", price_cents: 100, currency: "usd" },
    }));
    const err = await getOrCreateGooglePlace(client, "ChIJ-new").catch((e) => e);
    expect(err).toBeInstanceOf(EFError);
    expect(paymentRequiredCents(err)).toBe(100);
    expect(calls.map((c) => c.fn)).toEqual(["consumer-place-create"]);
  });

  it("reads no price from other failures", () => {
    expect(paymentRequiredCents(new Error("x"))).toBeNull();
    expect(
      paymentRequiredCents(
        new EFError("no", { fn: "f", code: "monthly_limit", status: 429, body: { price_cents: 100 } }),
      ),
    ).toBeNull();
  });
});

describe("the return screen maps every status", () => {
  const payment = (status: string, place: { id: string; slug: string } | null = null) => ({
    status: status as never,
    amount_cents: 100,
    currency: "usd" as const,
    name: "Casa",
    place,
  });
  const at = (elapsedMs: number, cancelled = false) => ({ elapsedMs, cancelled });

  it("opens a created place", () => {
    expect(
      placeCreateReturnView(payment("created", { id: "u1", slug: "casa" }), at(0)),
    ).toEqual({ kind: "open", href: "/place/casa" });
  });

  it("asks again while it runs, then says a few minutes after 30 s", () => {
    for (const s of ["open", "paid", "creating"]) {
      expect(placeCreateReturnView(payment(s), at(2_000)).kind, s).toBe("poll");
      expect(placeCreateReturnView(payment(s), at(RETURN_POLL_FOR_MS)), s).toMatchObject({
        kind: "done",
        line: "We're adding Casa. It'll be on Mesita in a few minutes.",
      });
    }
  });

  it("says the money is on its way back on a refund", () => {
    for (const s of ["refunded", "refund_pending"]) {
      expect(placeCreateReturnView(payment(s), at(0))).toMatchObject({
        kind: "done",
        line: "We couldn't add Casa. Your US$1 is on its way back.",
      });
    }
  });

  it("says nothing was charged on an expired or cancelled payment", () => {
    const line = "Your payment didn't finish. Nothing was charged.";
    expect(placeCreateReturnView(payment("expired"), at(0))).toMatchObject({ line });
    expect(placeCreateReturnView(payment("open"), at(0, true))).toMatchObject({ line });
    // A cancel that found the payment taken carries on.
    expect(placeCreateReturnView(payment("paid"), at(0, true)).kind).toBe("poll");
  });

  it("the confirm leaves for Checkout once, only on a checkout step", () => {
    const src = readFileSync(
      join(__dirname, "../../components/consumer/search/GeneratePlaceDialog.tsx"),
      "utf8",
    );
    const doors = src.match(/window\.location\.(assign|replace|href)/g) ?? [];
    expect(doors).toEqual(["window.location.assign"]);
    const door = src.indexOf("window.location.assign(step.url)");
    expect(door).toBeGreaterThan(-1);
    const stepAt = src.indexOf("const step = paidConfirmStep(answer");
    expect(stepAt).toBeGreaterThan(-1);
    expect(src.lastIndexOf('if (step.go === "checkout")', door)).toBeGreaterThan(stepAt);
  });

  it("names a disputed payment, and never says fee", () => {
    expect(placeCreateReturnView(payment("disputed"), at(0)).kind).toBe("done");
    for (const s of ["open", "refunded", "expired", "disputed"]) {
      const v = placeCreateReturnView(payment(s), at(RETURN_POLL_FOR_MS));
      if (v.kind === "done") expect(v.line.toLowerCase()).not.toContain("fee");
    }
  });
});

// MESITA-5745 (Genesis H1): three products in one payment. The card trusts
// only the server's three options, picks Pro first, shows each total in
// the shared money format, and the start sends the picked plan, never an
// amount.
const OPTIONS = [
  { plan: 0, place_cents: 1000, plan_cents: 0, total_cents: 1000, currency: "usd", recommended: false },
  { plan: 1, place_cents: 1000, plan_cents: 9900, total_cents: 10900, currency: "usd", recommended: true },
  { plan: 2, place_cents: 1000, plan_cents: 99900, total_cents: 100900, currency: "usd", recommended: false },
];

describe("the three products", () => {
  it("reads the server's three options, sorted by plan", () => {
    const read = readPlaceCreateOptions([OPTIONS[2], OPTIONS[0], OPTIONS[1]]);
    expect(read?.map((o) => o.plan)).toEqual([0, 1, 2]);
    expect(read?.map((o) => o.total_cents)).toEqual([1000, 10900, 100900]);
  });

  it("trusts no list that is short, repeated, mispriced or another currency", () => {
    expect(readPlaceCreateOptions(undefined)).toBeNull();
    expect(readPlaceCreateOptions([])).toBeNull();
    expect(readPlaceCreateOptions(OPTIONS.slice(0, 2))).toBeNull();
    expect(readPlaceCreateOptions([OPTIONS[0], OPTIONS[1], OPTIONS[1]])).toBeNull();
    expect(
      readPlaceCreateOptions([OPTIONS[0], OPTIONS[1], { ...OPTIONS[2], total_cents: 100 }]),
    ).toBeNull();
    expect(
      readPlaceCreateOptions([OPTIONS[0], OPTIONS[1], { ...OPTIONS[2], currency: "mxn" }]),
    ).toBeNull();
    expect(
      readPlaceCreateOptions([OPTIONS[0], OPTIONS[1], { ...OPTIONS[2], plan: 3 }]),
    ).toBeNull();
    expect(
      readPlaceCreateOptions([{ ...OPTIONS[0], total_cents: 0, place_cents: 0 }, OPTIONS[1], OPTIONS[2]]),
    ).toBeNull();
  });

  it("the pricing read carries the options only while adding is paid", async () => {
    const read = (data: unknown) =>
      apiGetPlaceCreatePricing(fakeClient(() => ({ data })).client);
    const noRefund = { en: "No refunds.", es: "Sin reembolsos." };
    expect(
      await read({ ok: true, paid: true, price_cents: 1000, currency: "usd", no_refund: noRefund, options: OPTIONS }),
    ).toMatchObject({ paid: true, price_cents: 1000, no_refund: noRefund, options: OPTIONS });
    // Flag off: no options, the one-price card.
    expect(
      await read({ ok: true, paid: true, price_cents: 1000, currency: "usd", no_refund: noRefund }),
    ).toMatchObject({ paid: true, options: null });
    // Free mode never offers the products.
    expect(
      await read({ ok: true, paid: false, price_cents: 1000, currency: "usd", options: OPTIONS }),
    ).toMatchObject({ paid: false, options: null });
  });

  it("picks Pro first, and keeps a pick the list holds", () => {
    const options = readPlaceCreateOptions(OPTIONS)!;
    expect(defaultPlaceCreatePlan(options)).toBe(1);
    expect(defaultPlaceCreatePlan(options.map((o) => ({ ...o, recommended: false })))).toBe(1);
    expect(pickedPlaceCreateOption(options, 2)?.total_cents).toBe(100900);
    expect(pickedPlaceCreateOption(options, 0)?.total_cents).toBe(1000);
  });

  it("each row shows its total with currency, never a bare $, in English and Spanish", () => {
    const options = readPlaceCreateOptions(OPTIONS)!;
    expect(options.map((o) => placeCreateOptionRow(o, "en").total)).toEqual([
      "US$10",
      "US$109",
      "US$1,009",
    ]);
    for (const locale of ["en", "es-MX"]) {
      for (const o of options) {
        const row = placeCreateOptionRow(o, locale);
        expect(row.total).toMatch(/^US\$/);
        expect(row.title.length).toBeGreaterThan(0);
        expect(row.line.length).toBeGreaterThan(0);
        expect(`${row.title} ${row.line}`.toLowerCase()).not.toContain("fee");
      }
    }
    expect(placeCreateOptionRow(options[1]!, "es-MX").title).toContain("Premier Pro");
    expect(placeCreateOptionRow(options[2]!, "en").title).toContain("Premier Max");
    expect(placeCreateCardWords("es-MX").recommended).toBe("Recomendado");
    expect(placeCreateCardWords("en").pay("US$109")).toBe("Pay US$109 · Add to Mesita");
    expect(placeCreateCardWords("pt-BR").pay("US$109")).toBe("Pague US$109 · Adicionar ao Mesita");
  });

  it("the start sends the picked plan and no amount; left out, none", async () => {
    const { calls, client } = fakeClient(() => ({
      data: { ok: true, url: "https://checkout.stripe.com/c/pay/cs_1", row_id: "r1", amount_cents: 10900 },
    }));
    const answer = await apiStartPlaceCreate(client, {
      googlePlaceId: "ChIJ-new",
      returnUrl: "https://mesita.ai/search/add/done",
      plan: 1,
    });
    expect(answer).toMatchObject({ kind: "checkout", amountCents: 10900 });
    await apiStartPlaceCreate(client, {
      googlePlaceId: "ChIJ-new",
      returnUrl: "https://mesita.ai/search/add/done",
      plan: 0,
    });
    await apiStartPlaceCreate(client, {
      googlePlaceId: "ChIJ-new",
      returnUrl: "https://mesita.ai/search/add/done",
    });
    expect(calls.map((c) => c.body.plan)).toEqual([1, 0, undefined]);
    for (const c of calls) {
      expect(Object.keys(c.body).some((k) => /cents|amount|price/.test(k))).toBe(false);
    }
  });

  it("two starts in flight each send their own plan (no shared pick)", async () => {
    const { calls, client } = fakeClient((_fn, body) => ({
      data: {
        ok: true,
        url: `https://checkout.stripe.com/c/pay/cs_${String(body.plan)}`,
        row_id: `r${String(body.plan)}`,
        amount_cents: body.plan === 2 ? 100900 : 10900,
      },
    }));
    const base = { googlePlaceId: "ChIJ-new", returnUrl: "https://mesita.ai/search/add/done" };
    const [pro, max] = await Promise.all([
      apiStartPlaceCreate(client, { ...base, plan: 1 }),
      apiStartPlaceCreate(client, { ...base, plan: 2 }),
    ]);
    expect(calls.map((c) => c.body.plan).sort()).toEqual([1, 2]);
    expect(pro).toMatchObject({ kind: "checkout", rowId: "r1", amountCents: 10900 });
    expect(max).toMatchObject({ kind: "checkout", rowId: "r2", amountCents: 100900 });
  });

  it("plans off at start says why and keeps Pay off", () => {
    expect(paidConfirmStep({ kind: "refused", code: "plans_off", error: null })).toMatchObject({
      go: "message",
      retry: false,
    });
  });
});

// MESITA-5879: a free pricing read goes stale on a late 402, and an es
// guest reads every refusal and button in Spanish.
describe("the card after a late 402, and in Spanish", () => {
  it("a handed read that said free is read again; a paid or failed one is kept", () => {
    const free = { paid: false, options: null };
    const paid = { paid: true, options: OPTIONS };
    expect(pricingForPaidCard(free)).toBeUndefined();
    expect(pricingForPaidCard(paid)).toBe(paid);
    expect(pricingForPaidCard(null)).toBeNull();
    expect(pricingForPaidCard(undefined)).toBeUndefined();
  });

  it("every refusal has Spanish words, and the es card uses them", () => {
    expect(Object.keys(START_REFUSED_ES).sort()).toEqual(Object.keys(START_REFUSED).sort());
    for (const code of Object.keys(START_REFUSED)) {
      const es = paidConfirmStep({ kind: "refused", code, error: null }, "es-MX");
      const en = paidConfirmStep({ kind: "refused", code, error: null }, "en");
      expect(es, code).toMatchObject({ go: "message", text: START_REFUSED_ES[code] });
      expect(en, code).toMatchObject({ go: "message", text: START_REFUSED[code] });
      if (es.go === "message" && en.go === "message") expect(es.retry, code).toBe(en.retry);
    }
    expect(
      paidConfirmStep({ kind: "refused", code: "something_new", error: null }, "es-MX"),
    ).toMatchObject({ text: START_REFUSED_ES.invalid });
    expect(placeCreateCardWords("es-MX").tryAgain).toBe("Intentar de nuevo");
    expect(placeCreateCardWords("en").tryAgain).toBe("Try again");
  });

  it("a pt-BR guest reads Portuguese, never English (MESITA-5899)", () => {
    expect(Object.keys(START_REFUSED_PT).sort()).toEqual(Object.keys(START_REFUSED).sort());
    for (const code of Object.keys(START_REFUSED)) {
      expect(paidConfirmStep({ kind: "refused", code, error: null }, "pt-BR"), code).toMatchObject({
        text: START_REFUSED_PT[code],
      });
    }
    expect(placeCreateCardWords("pt-BR").tryAgain).toBe("Tentar de novo");
  });
});

describe("a failed status read after paying (MESITA-6070)", () => {
  const ef = (status: number | null) => new EFError("x", { fn: "f", status });
  it("keeps asking on a network or 5xx failure until 30 s, then says a few minutes", () => {
    for (const e of [new TypeError("Failed to fetch"), ef(null), ef(503)]) {
      expect(placeCreateReadFailureView(e, 2_000)).toBe("retry");
      expect(placeCreateReadFailureView(e, RETURN_POLL_FOR_MS)).toMatchObject({
        kind: "done",
        line: expect.stringContaining("a few minutes"),
      });
    }
  });
  it("retries a 401, 408 or 429 like a 5xx", () => {
    for (const status of [401, 408, 429]) {
      expect(placeCreateReadFailureView(ef(status), 2_000), String(status)).toBe("retry");
    }
  });
  it("fails only on a definite 4xx", () => {
    for (const status of [400, 403, 404, 410]) {
      expect(placeCreateReadFailureView(ef(status), 0), String(status)).toBe("failed");
    }
  });
});
