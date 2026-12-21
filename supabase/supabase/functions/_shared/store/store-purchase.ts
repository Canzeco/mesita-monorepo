// MESITA-7583: Add a place (US$20) and a year of Premier (US$200) bought
// through Apple's and Google's own payment sheet, behind the store_purchases
// flag, which is off. docs/mobile-app/store-rules.md.
//
// Three doors share this module:
//   consumer-store-purchase-verify  the phone sends the store's signed receipt
//   webhook-apple-store-event       Apple's App Store Server Notifications V2
//   webhook-google-play-event       Google's Real-time developer notifications
//
// The order is fixed and every step is a refusal until it passes:
//   1. the flag: off answers 404 not_available before any read, receipt check
//      or write (a store notification is then delivered again later);
//   2. the store's signature (store-verify.ts): no keys, 503 not_configured;
//   3. one row per store transaction (store_transactions, unique on the store
//      and its transaction id), inserted BEFORE anything is granted, so a
//      receipt sent twice or a notification that repeats changes nothing;
//   4. the grant, which runs the same add and the same Premier year the Stripe
//      payment runs. It is not wired yet (`grant` answers not_built): the
//      purchase row the app names as the store's account token comes with the
//      products in MESITA-7222, and the row stays `verified` until then.
//
// Premier is one payment for one year, never a subscription: both products
// are consumables. Add a place is always US$20. Vouchers, Pay Bill, gifts and
// bids never come here: they stay on Stripe everywhere.

export const STORE_PRODUCTS = {
  place_add: { cents: 2000 },
  premier_year: { cents: 20000 },
} as const;

export type StoreProduct = keyof typeof STORE_PRODUCTS;
export type Store = "apple" | "google";

/** The longest receipt or notification body a door reads (Apple's JWS runs a few KB). */
export const MAX_STORE_BODY_BYTES = 64 * 1024;

/** What a store's signed receipt says, once its signature checked. */
export type VerifiedPurchase = {
  store: Store;
  storeTransactionId: string;
  product: StoreProduct;
  /** Apple's appAccountToken, Google's obfuscatedAccountId: the purchase row the app named. */
  accountToken: string | null;
  sandbox: boolean;
  purchasedAt: string | null;
};

export type VerifyRefusal =
  | { ok: false; code: "not_configured"; missing: string[] }
  | { ok: false; code: "not_built" }
  | { ok: false; code: "invalid_receipt"; reason: string };

export type VerifyResult = { ok: true; purchase: VerifiedPurchase } | VerifyRefusal;

/** A store notification, once its signature checked. Only a refund moves anything. */
export type StoreNotice =
  | { kind: "refund"; store: Store; storeTransactionId: string }
  | { kind: "ignored"; type: string };

export type NoticeResult = { ok: true; notice: StoreNotice } | VerifyRefusal;

export type StoreRow = {
  id: string;
  store: Store;
  store_transaction_id: string;
  product: StoreProduct;
  consumer_id: string;
  status: "verified" | "granted" | "refunded";
};

export type GrantResult = { result: "granted" } | { result: "not_built" };

export type StoreDeps = {
  flagOn(): Promise<boolean>;
  verifyReceipt(store: Store, receipt: string): Promise<VerifyResult>;
  verifyNotice(store: Store, raw: string): Promise<NoticeResult>;
  /** Inserts the row once; a second call for the same store transaction answers the row that stands. */
  record(consumerId: string, purchase: VerifiedPurchase): Promise<{ row: StoreRow; replayed: boolean }>;
  markGranted(row: StoreRow): Promise<StoreRow>;
  /** Moves a row to refunded once; row null when none, changed false when it was already refunded. */
  markRefunded(store: Store, storeTransactionId: string): Promise<{ row: StoreRow | null; changed: boolean }>;
  grant(row: StoreRow): Promise<GrantResult>;
  revoke(row: StoreRow): Promise<void>;
};

export type Answer = { status: number; body: Record<string, unknown> };

const NOT_AVAILABLE: Answer = {
  status: 404,
  body: { ok: false, code: "not_available", error: "Store purchases are not on." },
};

export function parseStore(raw: unknown): Store | null {
  return raw === "apple" || raw === "google" ? raw : null;
}

export function parseProduct(raw: unknown): StoreProduct | null {
  return typeof raw === "string" && Object.hasOwn(STORE_PRODUCTS, raw) ? raw as StoreProduct : null;
}

function refusal(v: VerifyRefusal): Answer {
  if (v.code === "invalid_receipt") {
    return { status: 400, body: { ok: false, code: "invalid_receipt", error: "The store did not sign this purchase." } };
  }
  if (v.code === "not_configured") {
    return {
      status: 503,
      body: { ok: false, code: "not_configured", env_var: v.missing.join(","), error: "Store keys are not set." },
    };
  }
  return { status: 503, body: { ok: false, code: "not_built", error: "Store receipt checks are not built yet." } };
}

/** consumer-store-purchase-verify: { store, product, receipt } from a signed-in guest. */
export async function receiveStorePurchase(
  deps: StoreDeps,
  consumerId: string,
  body: Record<string, unknown>,
): Promise<Answer> {
  if (!(await deps.flagOn())) return NOT_AVAILABLE;

  const store = parseStore(body.store);
  const product = parseProduct(body.product);
  const receipt = typeof body.receipt === "string" ? body.receipt.trim() : "";
  if (!store || !product || !receipt || receipt.length > MAX_STORE_BODY_BYTES) {
    return { status: 400, body: { ok: false, code: "invalid", error: "store, product and receipt are required" } };
  }

  const verified = await deps.verifyReceipt(store, receipt);
  if (!verified.ok) return refusal(verified);
  const purchase = verified.purchase;
  if (purchase.store !== store || purchase.product !== product) {
    return { status: 400, body: { ok: false, code: "invalid_receipt", error: "The receipt is for another product." } };
  }

  const { row, replayed } = await deps.record(consumerId, purchase);
  if (row.consumer_id !== consumerId) {
    return { status: 409, body: { ok: false, code: "not_yours", error: "This purchase belongs to another account." } };
  }
  if (row.status !== "verified") {
    return { status: 200, body: { ok: true, status: row.status, replayed: true } };
  }

  const granted = await deps.grant(row);
  if (granted.result === "not_built") {
    console.warn("[store] grant_not_built", { row_id: row.id, product: row.product });
    return { status: 200, body: { ok: true, status: "verified", granted: false, replayed } };
  }
  const after = await deps.markGranted(row);
  return { status: 200, body: { ok: true, status: after.status, granted: true, replayed } };
}

/** webhook-apple-store-event and webhook-google-play-event: the store's signed notice. */
export async function receiveStoreNotice(deps: StoreDeps, store: Store, raw: string): Promise<Answer> {
  if (!(await deps.flagOn())) return NOT_AVAILABLE;

  const verified = await deps.verifyNotice(store, raw);
  if (!verified.ok) return refusal(verified);
  const notice = verified.notice;
  if (notice.kind === "ignored") return { status: 200, body: { ok: true, ignored: notice.type } };

  const { row, changed } = await deps.markRefunded(notice.store, notice.storeTransactionId);
  if (!row) {
    console.warn("[store] refund_unknown_transaction", { store: notice.store, id: notice.storeTransactionId });
    return { status: 200, body: { ok: true, unknown: true } };
  }
  if (changed) await deps.revoke(row);
  return { status: 200, body: { ok: true, status: "refunded", replayed: !changed } };
}
