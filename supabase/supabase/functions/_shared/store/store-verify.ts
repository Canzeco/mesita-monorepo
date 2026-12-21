// MESITA-7583: checking Apple's and Google's signatures. Mesita holds none of
// the store server keys yet (MESITA-7222, Pato's): until they are set every
// check answers not_configured and nothing is recorded.
//
// The keys each store needs, as Edge Function secrets:
//   Apple   APPLE_IAP_BUNDLE_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_KEY_ID,
//           APPLE_IAP_PRIVATE_KEY (the App Store Server API key, .p8)
//   Google  GOOGLE_PLAY_PACKAGE_NAME, GOOGLE_PLAY_SERVICE_ACCOUNT_JSON (a
//           service account with the Play Developer API's financial reads),
//           GOOGLE_PLAY_PUBSUB_AUDIENCE (the push subscription's audience)
//
// With every key set the check still answers not_built: Apple's signed
// transaction (a JWS whose x5c chain ends at Apple Root CA G3) and Google's
// purchases.products.get read are written against the sandbox purchases of
// MESITA-7222, never blind. A receipt is never trusted unchecked.

import type { NoticeResult, Store, VerifyRefusal, VerifyResult } from "./store-purchase.ts";

export const STORE_KEYS: Record<Store, readonly string[]> = {
  apple: ["APPLE_IAP_BUNDLE_ID", "APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_ID", "APPLE_IAP_PRIVATE_KEY"],
  google: ["GOOGLE_PLAY_PACKAGE_NAME", "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "GOOGLE_PLAY_PUBSUB_AUDIENCE"],
};

export type EnvRead = (name: string) => string | undefined;

/** The store's secrets that are not set, in STORE_KEYS order. */
export function storeKeysMissing(store: Store, env: EnvRead): string[] {
  return STORE_KEYS[store].filter((name) => !(env(name) ?? "").trim());
}

function notReady(store: Store, env: EnvRead): VerifyRefusal {
  const missing = storeKeysMissing(store, env);
  if (missing.length) return { ok: false, code: "not_configured", missing };
  return { ok: false, code: "not_built" };
}

export function verifyStoreReceipt(store: Store, _receipt: string, env: EnvRead): Promise<VerifyResult> {
  return Promise.resolve(notReady(store, env));
}

export function verifyStoreNotice(store: Store, _raw: string, env: EnvRead): Promise<NoticeResult> {
  return Promise.resolve(notReady(store, env));
}
