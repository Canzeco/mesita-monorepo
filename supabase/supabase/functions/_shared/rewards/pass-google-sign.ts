// Signing for Google Wallet in the Edge runtime (MESITA-7706).
//
// Google takes a card as a JWT signed RS256 with a service account's key: the
// "save" link is https://pay.google.com/gp/v/save/<jwt>, and the same key
// signs the assertion that buys an access token for later updates. Web Crypto
// does both. pass-sign.test.ts signs with a throwaway key and checks it.

import { base64Url } from "../core/link-token.ts";
import { ascii, readPem } from "./pass-der.ts";

const RSA_SHA256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

export type GoogleSigner = {
  /** The service account's address: the JWT's issuer. */
  email: string;
  key: CryptoKey;
  /** Mesita's issuer id in Google Wallet: every class and object id starts with it. */
  issuerId: string;
};

/** The signer from the service account's JSON key file and the issuer id.
 *  Throws, naming no secret value, when they do not make one. */
export async function readGoogleSigner(serviceAccountJson: string, issuerId: string): Promise<GoogleSigner> {
  let account: { client_email?: unknown; private_key?: unknown };
  try {
    account = JSON.parse(serviceAccountJson);
  } catch {
    throw new Error("service account: it is not JSON; paste the whole key file");
  }
  if (typeof account.client_email !== "string" || typeof account.private_key !== "string") {
    throw new Error("service account: it has no client_email or no private_key");
  }
  if (!/^\d{5,30}$/.test(issuerId)) throw new Error("issuer id: it is not a number");
  const key = await crypto.subtle.importKey("pkcs8", readPem(account.private_key).der, RSA_SHA256, false, ["sign"]);
  return { email: account.client_email, key, issuerId };
}

const part = (v: unknown) => base64Url(ascii(JSON.stringify(v)));

/** A compact JWT, RS256. */
export async function signJwt(key: CryptoKey, claims: Record<string, unknown>): Promise<string> {
  const head = `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}`;
  return `${head}.${base64Url(new Uint8Array(await crypto.subtle.sign(RSA_SHA256, key, ascii(head))))}`;
}

export const GOOGLE_SAVE_ORIGIN = "https://pay.google.com/gp/v/save/";

/** The "Save to Google Wallet" JWT for these classes and objects. `origins`
 *  are the sites whose page may show the button. */
export function signSaveJwt(signer: GoogleSigner, payload: Record<string, unknown>, origins: string[], at = new Date()): Promise<string> {
  return signJwt(signer.key, { iss: signer.email, aud: "google", typ: "savetowallet", iat: Math.floor(at.getTime() / 1000), origins, payload });
}
