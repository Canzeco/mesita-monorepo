// "I run this place" (MESITA-3103). Since the Business app signs in with
// Google only (MESITA-3105), the proof is a review: a short request a
// super-admin approves or rejects in the Business app's Internal page.
// (`phone_match` rows from before stay valid until they expire.)
//
// MESITA-3093's code channel (Twilio Verify to the listing phone, `phone_code`)
// writes the same rows when it ships; until then it does not exist.
//
// The one writer of place_verification_requests (MESITA-5448); approval
// closes a request inside the place_verification_approve RPC.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { phoneDigits } from "../core/phone.ts";
import { json } from "../core/http.ts";
import { requireAdminRequest } from "../core/request.ts";
import { isLiveManager, managerRow, shapeOwners } from "./place-access.ts";
import type { PendingRequestView, PendingVerification } from "./pending-verification.ts";
import { readPlaces } from "../places/place-read.ts";

export type { PendingVerification };

/** The country calling code of a place's country, read from its currency
 *  (places.currency follows Google's address country, MESITA-3913):
 *  MXN → 52, USD → 1. Null when the currency names no country we know. */
export function callingCodeForCurrency(currency: string | null | undefined): string | null {
  switch ((currency ?? "").trim().toUpperCase()) {
    case "MXN":
      return "52";
    case "USD":
      return "1";
    default:
      return null;
  }
}

/** A WhatsApp number as a guest typed it, in E.164 (`+525512345678`), or
 *  null when it cannot be one (MESITA-5909). A number with `+` or `00` keeps
 *  its own country; a local one takes the place's calling code: ten digits in
 *  Mexico or the US, or the code already written without the `+`. Mexico's
 *  retired mobile `1` after 52 (`+52 1 55…`) is dropped: WhatsApp has no such
 *  number. */
export function whatsAppE164(raw: string | null | undefined, callingCode: string | null): string | null {
  const typed = raw?.trim() ?? "";
  if (!typed) return null;
  let digits = phoneDigits(typed);
  if (typed.startsWith("+")) {
    // kept as written
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (callingCode && digits.length === 10) {
    digits = callingCode + digits;
  } else if (callingCode && digits.length === 10 + callingCode.length && digits.startsWith(callingCode)) {
    // the country code typed without its plus
  } else {
    return null;
  }
  if (digits.startsWith("521") && digits.length === 13) digits = `52${digits.slice(3)}`;
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}

/** The wa.me link that opens a chat with a stored contact; null unless the
 *  contact is E.164. A request from before MESITA-5909 holds what the guest
 *  typed, and a guess could open a stranger's chat, so it gets no link. */
export function whatsAppUrl(contact: string | null | undefined): string | null {
  const c = contact?.trim() ?? "";
  if (!c.startsWith("+")) return null;
  const digits = phoneDigits(c);
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null;
}

/** Each pending request with its place's name and its wa.me link; a failed
 *  name read is returned as the error, never shown as nameless places. */
export async function withPlaceNames(
  admin: SupabaseClient,
  pending: PendingRequestView[],
  source: string,
): Promise<{ pending: PendingVerification[] } | { error: string }> {
  const placeIds = [...new Set(pending.map((p) => p.place_id))];
  const names = new Map<string, string | null>();
  if (placeIds.length > 0) {
    const { data, error } = await readPlaces(admin, "id, name").in("id", placeIds);
    if (error) {
      console.error(`[${source}] place names:`, error.message);
      return { error: `place_names: ${error.message}` };
    }
    for (const r of (data ?? []) as Array<{ id: string; name: string | null }>) names.set(r.id, r.name);
  }
  return { pending: pending.map((p) => ({ ...p, place_name: names.get(p.place_id) ?? null, whatsapp_url: whatsAppUrl(p.contact) })) };
}

/** How many pending requests one read of the queue returns. */
export const PENDING_CAP = 200;

/** Every pending request across places, oldest first, PENDING_CAP at most,
 *  each with its place's name, the WhatsApp number and the guest's own facts:
 *  the queue behind business-verifications-list and admin-verifications-list.
 *  `more` is true only when a request past the cap is waiting: one extra row
 *  is read to know (MESITA-5909). */
export async function listPendingVerifications(
  admin: SupabaseClient,
  source: string,
): Promise<{ pending: PendingVerification[]; more: boolean } | { error: string }> {
  const { data, error } = await admin
    .from("place_verification_requests")
    .select("id, place_id, consumer_id, name, role, contact, note, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(PENDING_CAP + 1);
  if (error) return { error: error.message };
  const rows = (data ?? []) as Parameters<typeof shapeOwners>[2];
  const more = rows.length > PENDING_CAP;
  const { pending } = await shapeOwners(admin, [], rows.slice(0, PENDING_CAP));
  const named = await withPlaceNames(admin, pending, source);
  if ("error" in named) return named;
  return { pending: named.pending, more };
}

/** admin-verifications-list (MESITA-5674): the queue for the admin console,
 *  super-admin only. It lists; deciding stays in business-verification-decide. */
export async function handleAdminVerificationsList(req: Request): Promise<Response> {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const result = await listPendingVerifications(ctx.admin, "admin-verifications-list");
  if ("error" in result) return json({ ok: false, error: result.error }, 500);
  return json({ ok: true, pending: result.pending, more: result.more });
}

/** How long a verification lasts before the guest proves it again. */
export const VERIFICATION_DAYS = 365;

/** The listing phone as a guest may see it before proving anything:
 *  `+52 ••• ••• 12 34`. Null when there is none. */
export function maskPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = phoneDigits(raw);
  if (digits.length < 4) return null;
  const tail = digits.slice(-4);
  const country = raw.trim().startsWith("+") && digits.length > 10 ? `+${digits.slice(0, digits.length - 10)} ` : "";
  return `${country}••• ••• ${tail.slice(0, 2)} ${tail.slice(2)}`;
}

/** Whose place it is, as a stranger may see it (MESITA-3155: "the email
 *  termination of the owner"): the first letter and the domain,
 *  `p•••@canzeco.com`. Null when there is no usable address. */
export function maskEmail(raw: string | null | undefined): string | null {
  const email = raw?.trim();
  const at = email ? email.lastIndexOf("@") : -1;
  if (!email || at < 1 || at === email.length - 1) return null;
  return `${email[0]}•••${email.slice(at)}`;
}

/** Trimmed text within a limit, or null when blank; `undefined` for too long. */
export function boundedText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? undefined : t;
}

/** The pending request row (business-verification-request); 23505 when one is already pending. */
export function insertVerificationRequest(
  admin: SupabaseClient,
  row: { place_id: string; consumer_id: string; name: string; role: string; contact: string; note: string | null },
) {
  return admin.from("place_verification_requests").insert(row);
}

/** Rejects a request still pending (business-verification-decide); null data when already decided. */
export async function rejectVerificationRequest(admin: SupabaseClient, requestId: string, reviewerEmail: string | null, note: string | null) {
  return await admin
    .from("place_verification_requests")
    .update({ status: "rejected", decided_at: new Date().toISOString(), reviewer_email: reviewerEmail, decision_note: note })
    .eq("id", requestId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
}

const REQUESTS_PER_DAY = 3;

/** "This is my place" for a signed-in guest with an account
 *  (business-verification-request, MESITA-3103; moved from its index.ts,
 *  MESITA-5448): the place, already-owner, already-pending, the details, three
 *  a day, then the pending row. */
export async function requestVerification(
  admin: SupabaseClient,
  userId: string,
  placeId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const { data: place, error: placeErr } = await readPlaces(admin, "id, state, currency")
    .eq("id", placeId)
    .maybeSingle();
  if (placeErr) return json({ ok: false, error: placeErr.message }, 500);
  if (!place || (place.state !== "active" && place.state !== "paused")) {
    return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  }

  try {
    const row = await managerRow(admin, placeId, userId);
    if (isLiveManager(row)) return json({ ok: true, outcome: "already_owner" });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }

  const { data: pending } = await admin
    .from("place_verification_requests")
    .select("id")
    .eq("place_id", placeId)
    .eq("consumer_id", userId)
    .eq("status", "pending")
    .maybeSingle();
  if (pending) return json({ ok: true, outcome: "already_pending" });

  const name = boundedText(body.name, 80);
  const role = boundedText(body.role, 80);
  const contact = boundedText(body.contact, 40);
  const note = boundedText(body.note, 500);
  if (name === undefined || role === undefined || contact === undefined || note === undefined) {
    return json({ ok: false, code: "invalid", error: "Name and role are 80 characters at most, the WhatsApp number 40, the note 500" }, 400);
  }
  if (!name || !role || !contact) return json({ ok: true, outcome: "needs_details" });
  // Stored in E.164 so the admin console's wa.me link opens this number and
  // no other (MESITA-5909): a local number takes the place's country.
  const whatsapp = whatsAppE164(contact, callingCodeForCurrency((place as { currency?: string | null }).currency));
  if (!whatsapp) {
    return json({
      ok: false,
      code: "invalid_contact",
      error: "Write a WhatsApp number we can reach you at, with its country code, e.g. +52 55 1234 5678",
    }, 400);
  }

  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error: countErr } = await admin
    .from("place_verification_requests")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", userId)
    .gte("created_at", since);
  if (countErr) return json({ ok: false, error: countErr.message }, 500);
  if ((count ?? 0) >= REQUESTS_PER_DAY) {
    return json({ ok: false, code: "too_many_requests", error: "You can send three requests a day. Try again tomorrow." }, 429);
  }

  const { error } = await insertVerificationRequest(admin, { place_id: placeId, consumer_id: userId, name, role, contact: whatsapp, note });
  if (error) {
    if (error.code === "23505") return json({ ok: true, outcome: "already_pending" });
    return json({ ok: false, error: error.message }, 500);
  }
  console.log(JSON.stringify({ fn: "business-verification-request", place_id: placeId, outcome: "pending" }));
  return json({ ok: true, outcome: "pending" });
}
