import type { PrepayStatus } from "./voucher-api";
import { setSession, signOut } from "@/features/auth";
import { wakeableSleep } from "@/lib/realtime";
import { supabase } from "@/lib/supabase";

import { buyAnswerEarlier, buyAttemptClosed, buyAttemptKey, buyAttempts, buyStatusEnd, EARLIER_WENT_THROUGH, earlierWentThroughMessage, waitForPurchase } from "./buy-attempt";

// MESITA-5645 (money): "processing" is not bought. An undecided purchase
// keeps its request id, so a second tap, also after the buy screen was left,
// replays the same purchase and never starts a second one.

const KEY = buyAttemptKey({ guestId: "g1", placeId: "place-1", voucher: "voucher_1000", qty: 1, cardId: "pm_1", priceCents: 100_000 });
let n = 0;
const newId = () => `id-${++n}`;

afterEach(() => buyAttempts.end(KEY));

test("only paid is bought; under review and still at the bank keep waiting", () => {
  expect(buyStatusEnd("paid")).toBe("bought");
  expect(buyStatusEnd("failed")).toBe("failed");
  expect(buyStatusEnd("expired")).toBe("failed");
  expect((["processing", "requires_action", "unknown"] as const).map(buyStatusEnd)).toEqual(["waiting", "waiting", "waiting"]);
});

test("a second tap for the same voucher, card and price sends the same request id until the purchase ends", () => {
  const first = buyAttempts.take(KEY, newId);
  expect(first.tries).toBe(1);
  // The status reads ran out with the purchase undecided: nothing ended it.
  expect(buyStatusEnd("processing")).toBe("waiting");
  // The tap after it, on this screen or on a new one (the attempt is not the screen's).
  const second = buyAttempts.take(KEY, newId);
  expect(second.id).toBe(first.id);
  expect(second.tries).toBe(2);
  // Two taps at once take the same attempt too.
  expect([buyAttempts.take(KEY, newId).id, buyAttempts.take(KEY, newId).id]).toEqual([first.id, first.id]);
  // Paid, failed or refused for good: the next tap is a new purchase.
  buyAttempts.end(KEY);
  expect(buyAttempts.has(KEY)).toBe(false);
  expect(buyAttempts.take(KEY, newId).id).not.toBe(first.id);
});

test("another price, card, voucher, place or guest is another purchase", () => {
  const base = { guestId: "g1", placeId: "place-1", voucher: "voucher_1000", qty: 1, cardId: "pm_1", priceCents: 100_000 };
  const keys = [base, { ...base, priceCents: 120_000 }, { ...base, cardId: "pm_2" }, { ...base, voucher: "voucher_200" }, { ...base, placeId: "place-2" }, { ...base, guestId: "g2" }, { ...base, guestId: null }].map(buyAttemptKey);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys[0]).toBe(KEY);
});

// MESITA-5848 (money): only a closed purchase frees the request id.
test("a refusal frees the attempt only when the server says the purchase is closed", () => {
  for (const code of ["closed", "card_declined", "card_needs_auth"]) expect(buyAttemptClosed(code, false)).toBe(true);
  expect(buyAttemptClosed("card_failed", true)).toBe(true);
  // A 4xx on the replay of a purchase still under review keeps the id.
  for (const code of ["card_not_found", "place_cap", "price_changed", "in_progress", "stripe_unreachable", null]) {
    expect(buyAttemptClosed(code, false)).toBe(false);
  }
  expect(buyAttemptClosed("card_failed", false)).toBe(false);
  expect(buyAttemptClosed("card_not_found", true)).toBe(false);
});

test("a card_not_found on the replay keeps the request id: the next tap reads the same purchase", () => {
  const first = buyAttempts.take(KEY, newId);
  if (buyAttemptClosed("card_not_found", first.tries === 1)) buyAttempts.end(KEY);
  expect(buyAttempts.take(KEY, newId).id).toBe(first.id);
});

/** A clock that only moves when the loop sleeps. */
function clock() {
  let t = 0;
  return { now: () => t, sleep: (ms: number) => Promise.resolve(void (t += ms)) };
}

test("the status reads: a failed read is processing; paid ends bought; time out ends waiting", async () => {
  const c = clock();
  const answers: (PrepayStatus | Error)[] = [new Error("offline"), "processing", "paid"];
  let reads = 0;
  const read = () => {
    const a = answers[reads++];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  expect(await waitForPurchase({ read, alive: () => true, everyMs: 2_000, forMs: 60_000, ...c })).toBe("bought");
  expect(reads).toBe(3);
  const slow = clock();
  expect(await waitForPurchase({ read: () => Promise.resolve("processing"), alive: () => true, everyMs: 2_000, forMs: 6_000, ...slow })).toBe("waiting");
});

test("leaving the buy screen stops the status reads: no read after it, and the end is `left`", async () => {
  const c = clock();
  let alive = true;
  let reads = 0;
  const read = () => {
    reads += 1;
    // The guest leaves while the second read is in flight; it then reads paid.
    if (reads === 2) alive = false;
    return Promise.resolve<PrepayStatus>(reads === 2 ? "paid" : "processing");
  };
  expect(await waitForPurchase({ read, alive: () => alive, everyMs: 2_000, forMs: 60_000, ...c })).toBe("left");
  expect(reads).toBe(2);
});

// MESITA-5848 (money): "Nothing new was charged" only about a purchase an
// earlier try left undecided, or one the server resumed.
test("a kept place_cap retry that succeeds is this tap's charge, not an earlier purchase", () => {
  const first = buyAttempts.take(KEY, newId);
  // 409 place_cap: no row, the attempt is kept but not held.
  if (buyAttemptClosed("place_cap", first.tries === 1)) buyAttempts.end(KEY);
  const second = buyAttempts.take(KEY, newId);
  expect(second.id).toBe(first.id);
  expect(second.tries).toBe(2);
  expect(buyAnswerEarlier(false, second.held)).toBe(false);
  // The server's resume of an open twin is earlier.
  expect(buyAnswerEarlier(true, second.held)).toBe(true);
});

test("a try that ended undecided holds the attempt: the next tap's success is the earlier purchase", () => {
  buyAttempts.take(KEY, newId);
  buyAttempts.hold(KEY);
  const next = buyAttempts.take(KEY, newId);
  expect(buyAnswerEarlier(false, next.held)).toBe(true);
  // A new attempt after the end starts unheld.
  buyAttempts.end(KEY);
  expect(buyAttempts.take(KEY, newId).held).toBe(false);
});

// MESITA-5906 (money): a purchase resumed from another card is charged on the
// card it opened with; the guest is told which.
test("an earlier purchase names the card it charged, when the server named it", () => {
  expect(earlierWentThroughMessage({ brand: "visa", last4: "4242" })).toContain("VISA •••• 4242");
  expect(earlierWentThroughMessage(null)).toBe(EARLIER_WENT_THROUGH.message);
});

// MESITA-5814: with the guest's channel joined, the wait between status reads
// is long and the purchase's event ends it.
test("money: the purchase's event reads its status at once, and a read in flight is not doubled", async () => {
  const timers: (() => void)[] = [];
  const clock = {
    setTimeout: (fn: () => void) => (timers.push(fn), fn),
    clearTimeout: (h: unknown) => {
      const i = timers.indexOf(h as () => void);
      if (i >= 0) timers.splice(i, 1);
    },
  };
  const { sleep, wake } = wakeableSleep(clock);
  let status: "processing" | "paid" = "processing";
  let reads = 0;
  const read = jest.fn(async () => {
    reads += 1;
    return status;
  });
  const end = waitForPurchase({
    read,
    alive: () => true,
    // Live: the long wait; the event ends it.
    everyMs: () => 10_000,
    forMs: 60_000,
    sleep,
  });
  await new Promise((r) => setImmediate(r));
  expect(reads).toBe(1);
  // The bank answers; the database tells the channel. Two events arrive at
  // once (the purchase and its balance): one more read, not two.
  status = "paid";
  wake();
  wake();
  await expect(end).resolves.toBe("bought");
  expect(reads).toBe(2);
  // Nothing is left asleep to read again later.
  for (const fn of timers.splice(0)) fn();
  await new Promise((r) => setImmediate(r));
  expect(reads).toBe(2);
});

// MESITA-5936 (money): with the channel joined the waits are long, but none
// runs past forMs: "still confirming" shows by 60 s, not up to 10 s after.
test("money: the last live wait is cut to the time left, so the wait ends at forMs", async () => {
  const c = clock();
  const waits: number[] = [];
  const end = await waitForPurchase({
    read: () => Promise.resolve("processing"),
    alive: () => true,
    everyMs: () => 7_000,
    forMs: 60_000,
    now: c.now,
    sleep: (ms) => {
      waits.push(ms);
      return c.sleep(ms);
    },
  });
  expect(end).toBe("waiting");
  expect(c.now()).toBe(60_000);
  expect(waits.at(-1)).toBe(4_000);
  expect(Math.max(...waits)).toBe(7_000);
});

// MESITA-7728 (money): a held attempt is its guest's. A second guest on the
// same phone never reads it (no "Mesita is checking" over their own Pay), and
// a sign-out drops every one.
test("a held attempt is found only by the guest who started it", () => {
  const kept = { guestId: "g1", purchaseId: "p1", placeId: "place-1", voucher: "voucher_1000", qty: 1, name: "Big", cardId: "pm_1" };
  const mine = buyAttempts.take(KEY, newId);
  buyAttempts.hold(KEY, mine.id, kept);
  expect(buyAttempts.heldAt("g1", "place-1", "voucher_1000", 1)).toEqual({ key: KEY, id: mine.id, purchase: kept });
  expect(buyAttempts.ofPurchase("p1", "g1")).toEqual(kept);
  expect(buyAttempts.anyHeld("g1")).toBe(true);
  for (const other of ["g2", null]) {
    expect(buyAttempts.heldAt(other, "place-1", "voucher_1000", 1)).toBeUndefined();
    expect(buyAttempts.ofPurchase("p1", other)).toBeUndefined();
    expect(buyAttempts.anyHeld(other)).toBe(false);
  }
});

test("signing out drops every attempt: the same key is a new request id afterwards", async () => {
  jest.spyOn(supabase.auth, "signOut").mockResolvedValue({ error: null });
  setSession({ guestId: "g1" });
  const mine = buyAttempts.take(KEY, newId);
  buyAttempts.hold(KEY, mine.id, { guestId: "g1", purchaseId: "p1", placeId: "place-1", voucher: "voucher_1000", qty: 1, name: "Big", cardId: null });
  await signOut();
  expect(buyAttempts.has(KEY)).toBe(false);
  expect(buyAttempts.anyHeld("g1")).toBe(false);
  expect(buyAttempts.take(KEY, newId).id).not.toBe(mine.id);
  jest.restoreAllMocks();
});
