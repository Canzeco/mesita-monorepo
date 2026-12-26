// Who acts on a bill from the waiter's side: the phone's scan token
// (MESITA-5464, MESITA-6209) and never the bill's own guest (MESITA-6774).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isUuid } from "../places/place-id.ts";
import { staffDeviceHash } from "./staff.ts";
import { checkScanToken, readScanEpoch, scanTokenSecret } from "./scan-token.ts";
import { json } from "../core/http.ts";
import { bearerToken, isAnonymousBearer, verifyBearer } from "../core/auth.ts";
import { readBill } from "./pay-bill.ts";

// ── Staff ───────────────────────────────────────────────────────────────────

/** The place this phone's scan token is for, or null: scan_needed (also when
 *  Mesita staff revoked the place's tokens, MESITA-6209). Answers
 *  the phone's hash (kept on the bill) too. MESITA-5464: no waiter codes. */
export async function billStaff(
  admin: SupabaseClient,
  serviceKey: string,
  body: Record<string, unknown>,
  nowMs: number,
): Promise<{ placeId: string; keyHash: string } | null> {
  const { place_id: placeId, staff_token: token } = body;
  if (!isUuid(placeId)) return null;
  const key = await checkScanToken(scanTokenSecret(serviceKey), placeId, token, nowMs);
  // MESITA-6209: read only once the signature holds; a token minted before
  // Mesita staff bumped the place's epoch is revoked.
  if (!key || key.epoch !== await readScanEpoch(admin, placeId)) return null;
  return { placeId, keyHash: await staffDeviceHash(key.jti) };
}

/** The answer of a waiter door when `billStaff` is null: the page signs in
 *  again by the bill. One sentence for the four `service-bill-*` doors. */
export function scanNeeded(): Response {
  return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
}

/** Whose QR or bill a waiter door acts on: the QR's token hash, the bill, or
 *  the bill's guest already read. */
type BillGuestBy = { codeHash: string } | { billId: string } | { consumerId: string };

/** The guest of `by`, or null when there is none (an expired QR, no bill). */
async function readBillGuest(admin: SupabaseClient, by: BillGuestBy): Promise<string | null> {
  if ("consumerId" in by) return by.consumerId;
  if ("billId" in by) return (await readBill(admin, by.billId))?.consumer_id ?? null;
  // The hash is hex (sha256Hex), so it is safe inside the filter.
  if (!/^[0-9a-f]{64}$/.test(by.codeHash)) return null;
  const { data, error } = await admin.from("pay_codes").select("consumer_id")
    .or(`token_hash.eq.${by.codeHash},prev_token_hash.eq.${by.codeHash}`).limit(1);
  if (error) throw new Error(`pay_codes: ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : null) as { consumer_id?: unknown } | null | undefined;
  return typeof row?.consumer_id === "string" ? row.consumer_id : null;
}

/**
 * A GUEST IS NEVER THEIR OWN WAITER (MESITA-6774). The guest's phone holds
 * its own QR token, so without this a guest could call the waiter's doors
 * on their own QR: open a bill, send any amount, Pay as the guest and
 * Receive as the waiter, and get a Paid receipt nobody collected.
 *
 * The waiter's page (service.mesita.ai) signs no one in and sends only the
 * project key, so a real waiter costs nothing here: no read, no Auth call.
 * A call that carries a person's session is checked: when that person is the
 * guest of the QR or bill it acts on, it answers 403 `own_bill`. An invalid
 * session is no one, as on the waiter's page.
 *
 * What it does not stop: a call that drops the session. The waiter has no
 * account, so a sessionless call is any waiter; closing that needs the
 * waiter's side to prove itself (MESITA-6780).
 */
export async function ownBillRefusal(
  req: Request,
  env: { url: string; anonKey: string },
  admin: SupabaseClient,
  by: BillGuestBy,
): Promise<Response | null> {
  const token = bearerToken(req);
  if (isAnonymousBearer(token, req, env.anonKey)) return null;
  const user = await verifyBearer(token!, env);
  if (!user || user.is_anonymous) return null;
  const guest = await readBillGuest(admin, by);
  if (guest === null || guest !== user.id) return null;
  return json({ ok: false, code: "own_bill", error: "Your waiter scans your QR. You can't be your own waiter." }, 403);
}
