// MESITA-5180: a new place costs a price (money). The confirm reaches
// Checkout only from a start answer that carries one; a 402 from the free
// create never creates; the return screen says only what the status says.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  apiStartPlaceCreate,
  paymentRequiredCents,
  readStartAnswer,
} from "@/lib/api/place-create";
import { EFError } from "@/lib/api/_invoke";
import {
  paidConfirmStep,
  placeCreatePrice,
  placeCreateReturnUrl,
  placeCreateReturnView,
  RETURN_POLL_FOR_MS,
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

const START = "consumer-web-start-place-create";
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
    expect(calls.map((c) => c.fn)).toEqual(["consumer-web-create-place"]);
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
    expect(src.lastIndexOf('if (step.go === "checkout")', door)).toBeGreaterThan(
      src.indexOf("const step = paidConfirmStep(answer)"),
    );
  });

  it("names a disputed payment, and never says fee", () => {
    expect(placeCreateReturnView(payment("disputed"), at(0)).kind).toBe("done");
    for (const s of ["open", "refunded", "expired", "disputed"]) {
      const v = placeCreateReturnView(payment(s), at(RETURN_POLL_FOR_MS));
      if (v.kind === "done") expect(v.line.toLowerCase()).not.toContain("fee");
    }
  });
});
