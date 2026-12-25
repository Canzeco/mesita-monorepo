// The wallet passes' secrets, and what a door answers without them
// (MESITA-7706).
//
// Apple Wallet needs three Edge Function secrets, Google Wallet two. Both
// sets wait on Pato (MESITA-7734, MESITA-7735). Until a set is whole and
// reads, every door of that wallet answers 503 with `not_configured` and
// nothing else: which secret is missing, and why one does not read, goes to
// the server log with the issue that sets it, never to the answer.
//
//   APPLE_PASS_CERT_PEM    the Pass Type ID certificate, PEM. The pass type
//                          and the team are read from it.
//   APPLE_PASS_KEY_PEM     its private key, PEM, with no password
//   APPLE_WWDR_CERT_PEM    Apple's WWDR intermediate that signed it, PEM
//   GOOGLE_WALLET_ISSUER_ID             the issuer's number
//   GOOGLE_WALLET_SERVICE_ACCOUNT_JSON  the service account's key file, whole
//
// docs/rewards/wallet-passes.md says how each is made and pasted.

import { CORS } from "../core/cors.ts";
import { type AppleSigner, readAppleSigner } from "./pass-apple-sign.ts";
import { type GoogleSigner, readGoogleSigner } from "./pass-google-sign.ts";

type Read = (name: string) => string | undefined;
const env: Read = (n) => Deno.env.get(n);

export const WALLET_SECRETS = {
  apple: { names: ["APPLE_PASS_CERT_PEM", "APPLE_PASS_KEY_PEM", "APPLE_WWDR_CERT_PEM"], issue: "MESITA-7734" },
  google: { names: ["GOOGLE_WALLET_ISSUER_ID", "GOOGLE_WALLET_SERVICE_ACCOUNT_JSON"], issue: "MESITA-7735" },
} as const;

export type Wallet = keyof typeof WALLET_SECRETS;
export const isWallet = (v: unknown): v is Wallet => v === "apple" || v === "google";

const missing = (wallet: Wallet, read: Read): string[] => WALLET_SECRETS[wallet].names.filter((n) => !read(n)?.trim());

/** Which wallets have every secret set: what the card's read tells the page,
 *  so it shows a button only where pressing it can work. It does not open the
 *  secrets, so a certificate that is set and does not read still says true
 *  here and 503 at the door. */
export function walletsConfigured(read: Read = env): Record<Wallet, boolean> {
  return { apple: missing("apple", read).length === 0, google: missing("google", read).length === 0 };
}

/** The whole answer while a wallet's secrets are not there: the code alone. */
export function notConfigured(): Response {
  return new Response(JSON.stringify({ ok: false, code: "not_configured" }), { status: 503, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

function refuse(fnName: string, wallet: Wallet, detail: { missing: string[] } | { unreadable: string }): Response {
  console.error(`[${fnName}]`, JSON.stringify({ code: "not_configured", wallet, ...detail, set_by: WALLET_SECRETS[wallet].issue, see: "docs/rewards/wallet-passes.md" }));
  return notConfigured();
}

// A signer is read once an isolate and kept, keyed by the secrets it came
// from, so a changed secret is read again.
const kept = new Map<Wallet, { from: string; signer: Promise<unknown> }>();

async function signerOf<T>(fnName: string, wallet: Wallet, read: Read, make: (values: string[]) => Promise<T>): Promise<T | Response> {
  const lacking = missing(wallet, read);
  if (lacking.length) return refuse(fnName, wallet, { missing: lacking });
  const values = WALLET_SECRETS[wallet].names.map((n) => read(n)!.trim());
  const from = values.join("\u0000");
  let entry = kept.get(wallet);
  if (!entry || entry.from !== from) {
    entry = { from, signer: make(values) };
    kept.set(wallet, entry);
  }
  try {
    return await entry.signer as T;
  } catch (e) {
    // The reasons are this module's own words (pass-apple-sign.ts,
    // pass-google-sign.ts) or Web Crypto's: neither quotes a secret.
    return refuse(fnName, wallet, { unreadable: e instanceof Error ? e.message : "unknown" });
  }
}

/** Apple's signer, or the 503 while its secrets are missing or do not read. */
export function appleSigner(fnName: string, read: Read = env): Promise<AppleSigner | Response> {
  return signerOf(fnName, "apple", read, ([cert, key, wwdr]) => readAppleSigner({ cert, key, wwdr }));
}

/** Google's signer, or the 503 while its secrets are missing or do not read. */
export function googleSigner(fnName: string, read: Read = env): Promise<GoogleSigner | Response> {
  return signerOf(fnName, "google", read, ([issuerId, json]) => readGoogleSigner(json, issuerId));
}
