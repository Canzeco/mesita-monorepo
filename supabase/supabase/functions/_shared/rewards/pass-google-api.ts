// Google Wallet's REST API, the three calls a card needs (MESITA-7706).
//
// A save link may be 1,800 characters at most, and a whole card inside its
// JWT is longer. So the card is written to Google first (the class once, then
// the object), and the JWT only names it. The same write, later, is how a
// card in a Google Wallet changes: Google carries the new object to the
// phone by itself.
//
// Never run against Google: the issuer account does not exist yet
// (MESITA-7735). The request shapes follow Google's reference for
// genericClass and genericObject.

import { type GoogleSigner, signJwt } from "./pass-google-sign.ts";

const API = "https://walletobjects.googleapis.com/walletobjects/v1";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/wallet_object.issuer";
const WAIT_MS = 8_000;

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

// One access token an isolate, kept until a minute before it ends.
let held: { email: string; token: string; until: number } | null = null;

async function accessToken(signer: GoogleSigner, f: Fetch): Promise<string> {
  const now = Date.now();
  if (held && held.email === signer.email && held.until > now) return held.token;
  const iat = Math.floor(now / 1000);
  const assertion = await signJwt(signer.key, { iss: signer.email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 });
  const res = await f(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    signal: AbortSignal.timeout(WAIT_MS),
  });
  const body = await res.json().catch(() => null) as { access_token?: unknown; expires_in?: unknown; error?: unknown } | null;
  if (!res.ok || typeof body?.access_token !== "string") throw new Error(`google_token: ${res.status} ${typeof body?.error === "string" ? body.error : ""}`.trim());
  held = { email: signer.email, token: body.access_token, until: now + (Number(body.expires_in) || 3600) * 1000 - 60_000 };
  return held.token;
}

async function call(signer: GoogleSigner, f: Fetch, method: string, path: string, body: unknown): Promise<number> {
  const res = await f(`${API}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken(signer, f)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WAIT_MS),
  });
  await res.body?.cancel();
  return res.status;
}

const classesMade = new Set<string>();

/** The card in Google's hands, new or replaced, and its class before it. */
export async function saveGoogleObject(signer: GoogleSigner, object: Record<string, unknown>, f: Fetch = fetch): Promise<void> {
  const classId = String(object.classId);
  if (!classesMade.has(classId)) {
    // 409: the class is already there.
    const made = await call(signer, f, "POST", "genericClass", { id: classId });
    if (made !== 200 && made !== 409) throw new Error(`google_class: ${made}`);
    classesMade.add(classId);
  }
  if (await updateGoogleObject(signer, object, f) === "absent") {
    const made = await call(signer, f, "POST", "genericObject", object);
    // 409: another call made it between the two.
    if (made !== 200 && made !== 409) throw new Error(`google_object_insert: ${made}`);
  }
}

/** Replaces a card Google already has. "absent" when it has none: the guest
 *  never saved this card to Google Wallet, which is most cards. */
export async function updateGoogleObject(signer: GoogleSigner, object: Record<string, unknown>, f: Fetch = fetch): Promise<"updated" | "absent"> {
  const status = await call(signer, f, "PUT", `genericObject/${encodeURIComponent(String(object.id))}`, object);
  if (status === 200) return "updated";
  if (status === 404) return "absent";
  throw new Error(`google_object_update: ${status}`);
}
