// MESITA-7160: a place that changed its Stripe account keeps every payout on
// its Payouts page (data loss), each under the Commerce account it belongs to.
import { assertEquals } from "jsr:@std/assert@1";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { type AllPayoutsAnswer, isPayoutCursor, type PayoutAccount, readAllPayouts } from "./payouts-all.ts";
import { readPayoutsAnalytics } from "./monitor.ts";

const NEW: PayoutAccount = { stripe_account_id: "acct_new", commerce: [{ id: "c2", number: 2, since: "2026-11-01T00:00:00Z" }] };
const OLD: PayoutAccount = {
  stripe_account_id: "acct_old",
  commerce: [{ id: "c1", number: 1, since: "2026-08-01T00:00:00Z" }, { id: "c2", number: 2, since: "2026-10-20T00:00:00Z" }],
};

type Book = Array<{ id: string; created: string }>;

/** `n` payouts, one a day going back from `from`. */
function book(prefix: string, n: number, from: string): Book {
  return Array.from({ length: n }, (_, i) => ({ id: `po_${prefix}${i}`, created: new Date(Date.parse(from) - i * 86_400_000).toISOString() }));
}

/** Stripe with each account's payouts, newest first, paged as Stripe pages. */
function stripe(books: Record<string, Book | "down">): StripeCall {
  return (_m, path, params, opts) => {
    const all = books[opts?.stripeAccount as string];
    if (all === "down") return Promise.reject(new StripeError(path, "api_error", "", 403, "gone"));
    if (path === "balance") return Promise.resolve({ available: [{ amount: 100, currency: "mxn" }], pending: [] });
    const p = params as { limit: number; starting_after?: string };
    const from = p.starting_after ? all.findIndex((x) => x.id === p.starting_after) + 1 : 0;
    const data = all.slice(from, from + p.limit).map((x) => ({
      id: x.id,
      created: Date.parse(x.created) / 1000,
      amount: 500,
      currency: "mxn",
      status: "paid",
    }));
    return Promise.resolve({ data, has_more: from + p.limit < all.length });
  };
}

function ok(r: AllPayoutsAnswer) {
  if (r.state !== "ok") throw new Error(r.state);
  return r;
}

Deno.test("every payout of every account is listed once, newest first, and names its Commerce account", async () => {
  const news = book("n", 8, "2026-11-09T12:00:00Z");
  const olds = book("o", 24, "2026-10-25T12:00:00Z");
  const call = stripe({ acct_new: news, acct_old: olds });
  const seen: string[] = [];
  const numbers: Record<string, number | null> = {};
  let before: string | null = null;
  for (let page = 0; page < 10; page++) {
    const r = ok(await readAllPayouts(call, [NEW, OLD], before));
    for (const p of r.payouts) {
      seen.push(p.id);
      numbers[p.id] = p.account.number;
    }
    before = r.next;
    if (!before) break;
    assertEquals(isPayoutCursor(before), true, "the door takes back the cursor it gave");
  }
  assertEquals(seen, [...news, ...olds].map((p) => p.id));
  // The old Stripe account served account 1 until account 2 charged on it (20 October).
  assertEquals([numbers.po_n0, numbers.po_o5, numbers.po_o6, numbers.po_o23], [2, 2, 1, 1]);
});

Deno.test("one account pages with Stripe's own payout id, as before", async () => {
  const call = stripe({ acct_old: book("o", 11, "2026-10-25T12:00:00Z") });
  assertEquals(ok(await readAllPayouts(call, [OLD], null)).next, "po_o9");
  const second = ok(await readAllPayouts(call, [OLD], "po_o9"));
  assertEquals([second.payouts.map((p) => p.id), second.next], [["po_o10"], null]);
});

Deno.test("an account Stripe no longer answers for hides no other, and the page says so", async () => {
  const call = stripe({ acct_new: book("n", 1, "2026-11-05T12:00:00Z"), acct_old: "down" });
  const r = ok(await readAllPayouts(call, [NEW, OLD], null));
  assertEquals([r.payouts.map((p) => p.id), r.incomplete], [["po_n0"], true]);
  const money = await readPayoutsAnalytics(call, ["acct_new", "acct_old"]);
  assertEquals([money?.listed, money?.paid], [1, [{ currency: "MXN", cents: 500 }]]);
  assertEquals(await readAllPayouts(call, [OLD], null), { state: "stripe_error" });
  assertEquals(await readPayoutsAnalytics(call, ["acct_old"]), null);
  assertEquals(await readAllPayouts(call, [], null), { state: "no_account" });
});
