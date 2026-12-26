// Paying on the web (MESITA-8030): what the page may ask of the money doors,
// and what never leaves the server.
import { beforeEach, expect, it, vi } from "vitest";

const auth = { getSession: vi.fn(async () => ({ data: { session: { access_token: "t" } } })) };
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ auth }) }));

import { POST as here } from "@/app/api/here/route";
import { POST as answer } from "@/app/api/pay/answer/route";
import { POST as pay } from "@/app/api/pay/route";
import { asked, type Bill, needsCode } from "./bill";

const PLACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const BILL = "33333333-3333-4333-8333-333333333333";
const SITE = "https://rewards.mesita.ai";
let calls: [string, Record<string, unknown>][];
let doors: Record<string, [number, object]>;

beforeEach(() => {
  calls = [];
  doors = {
    "consumer-pay-place-name-get": [200, { ok: true, web_pay: true }],
    "consumer-pay-code-get": [200, { ok: true, code: null, bill: null }],
    "consumer-bill-answer": [200, { ok: true }],
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const name = new URL(url).pathname.split("/").pop()!;
    calls.push([name, JSON.parse(String(init.body))]);
    const [status, body] = doors[name];
    return new Response(JSON.stringify(body), { status });
  });
});

const post = (body: object, origin = SITE) => new Request(`${SITE}/api`, { method: "POST", headers: { origin }, body: JSON.stringify({ place: PLACE, ...body }) });
const accept = { bill: BILL, action: "accept", version: 2, use_credits: true };

it("answers a bill only from the site's own page", async () => {
  expect((await answer(post(accept, "https://evil.example"))).status).toBe(403);
  expect(calls).toEqual([]);
});

it("an accept carries the version and the credits choice on screen, or is refused", async () => {
  expect((await answer(post({ ...accept, version: undefined }))).status).toBe(400);
  expect((await answer(post({ ...accept, use_credits: undefined }))).status).toBe(400);
  expect((await answer(post({ ...accept, action: "other_way" }))).status).toBe(400);
  expect(calls).toEqual([]);
  await answer(post({ ...accept, use_credits: false, tender: "card", card_pm_id: "pm_1" }));
  expect(calls).toEqual([["consumer-bill-answer", { bill_id: BILL, action: "accept", version: 2, use_credits: false }]]);
});

it("a fault is a lost answer, a refusal is not", async () => {
  doors["consumer-bill-answer"] = [500, { ok: false }];
  expect(await (await answer(post(accept))).json()).toEqual({ ok: false, code: null, lost: true });
  doors["consumer-bill-answer"] = [409, { ok: false, code: "quote_changed" }];
  expect(await (await answer(post(accept))).json()).toEqual({ ok: false, code: "quote_changed", lost: false });
});

it("makes no QR while the switch is off, and still reads a bill already open", async () => {
  doors["consumer-pay-place-name-get"] = [200, { ok: true, web_pay: false }];
  expect(await (await pay(post({ mint: true }))).json()).toMatchObject({ off: true, code: null });
  expect(calls[1]).toEqual(["consumer-pay-code-get", {}]);
  doors["consumer-pay-code-get"] = [200, { ok: true, bill: { id: BILL, place: { id: PLACE } } }];
  expect((await (await pay(post({ bill: BILL }))).json()).bill.id).toBe(BILL);
});

it("nothing of another place leaves the server", async () => {
  doors["consumer-pay-code-get"] = [200, { ok: true, bill: { id: BILL, place: { id: OTHER } } }];
  expect((await (await pay(post({}))).json()).bill).toBeNull();
  const row = { currency: "MXN", spendable_cents: 500, pending_cents: 0 };
  doors["consumer-wallet-get"] = [200, { ok: true, balances: [{ ...row, place_id: OTHER }, { ...row, place_id: PLACE }] }];
  expect(await (await here(post({}))).json()).toEqual({ pay: true, credits: [row] });
});

it("credits off asks for the whole bill and tip", () => {
  const bill = { bill_cents: 10_000, tip_cents: 1_500, quote: { credit_cents: 4_000, outside_cents: 7_500 } } as Bill;
  expect(asked(bill, true)).toEqual({ credit: 4_000, outside: 7_500 });
  expect(asked(bill, false)).toEqual({ credit: 0, outside: 11_500 });
});

it("a live bill never gets a new QR, and a QR is not made twice at once", () => {
  const s = { live: false, code: null, skewMs: 0, nowMs: 1_000_000, mintedAt: 0 };
  expect(needsCode(s)).toBe(true);
  expect(needsCode({ ...s, live: true })).toBe(false);
  expect(needsCode({ ...s, mintedAt: 999_000 })).toBe(false);
});
