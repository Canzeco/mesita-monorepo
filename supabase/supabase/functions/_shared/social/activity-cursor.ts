// The Social feed's cursor (MESITA-6190): the last row a page held, how many
// events the walk has delivered, and whose walk it is, sealed with AES-GCM
// under a key derived from the service key. The client holds an opaque
// string: no time, no member id leaves (a signed-out visitor's times are
// coarsened to the day, MESITA-4246), and a forged or edited cursor does not
// open, so the next ranked page starts from the server's own number
// (`n`), never on what the client says it holds.

import { base64Url } from "../core/link-token.ts";

export type FeedCursor = {
  /** The last row's real time (cursor_at), as the database wrote it. */
  at: string;
  consumerId: string;
  placeId: string;
  kind: string;
  /** The last row was a private like (MESITA-8173): a place's tab puts those
   *  after their day's public events. Absent on a cursor from before it. */
  private?: boolean;
  /** Events delivered before the next page. */
  n: number;
  /** The viewer's id, or "anonymous". */
  viewer: string;
  /** The place the feed is of, or "". */
  scope: string;
};

const enc = new TextEncoder();

async function keyOf(serviceKey: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`activity-cursor:${serviceKey}`));
  return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
}

export async function sealCursor(serviceKey: string, cursor: FeedCursor): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyOf(serviceKey), enc.encode(JSON.stringify(cursor))),
  );
  const out = new Uint8Array(iv.length + body.length);
  out.set(iv);
  out.set(body, iv.length);
  return base64Url(out);
}

/** The cursor, or null when the string is not one this server sealed, or is
 *  another viewer's or another place's. */
export async function openCursor(
  serviceKey: string,
  token: unknown,
  expect: { viewer: string; scope: string },
): Promise<FeedCursor | null> {
  if (typeof token !== "string" || token.length < 30 || token.length > 600 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const bytes = fromB64url(token);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      await keyOf(serviceKey),
      bytes.slice(12),
    );
    const c = JSON.parse(new TextDecoder().decode(plain)) as Partial<FeedCursor>;
    if (
      typeof c.at !== "string" || typeof c.consumerId !== "string" || typeof c.placeId !== "string" ||
      typeof c.kind !== "string" || !Number.isInteger(c.n) || (c.n as number) < 0 ||
      c.viewer !== expect.viewer || c.scope !== expect.scope
    ) return null;
    return c as FeedCursor;
  } catch {
    return null;
  }
}
