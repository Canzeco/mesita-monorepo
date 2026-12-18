// "I run this place" (MESITA-3103). Since the Business app signs in with
// Google only (MESITA-3105), the proof is a review: a short request a
// super-admin approves or rejects in the Business app's Internal page.
// (`phone_match` rows from before stay valid until they expire.)
//
// Three channels write place_members: the call to the listing phone
// (`phone_code`, the default: business-place-code-check), this review, and the
// owner's invite (`invite`).
//
// The one writer of place_verification_requests (MESITA-5448); approval
// closes a request inside the place_verification_approve RPC; a staff reject
// is place_verification_decide's (MESITA-6170).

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

/** Each pending request with its place's name, its wa.me link, and whether the
 *  place already has a live owner (an approval then makes the guest an editor,
 *  MESITA-6170); a failed read is returned as the error, never shown as
 *  nameless places. */
export async function withPlaceNames(
  admin: SupabaseClient,
  pending: PendingRequestView[],
  source: string,
): Promise<{ pending: PendingVerification[] } | { error: string }> {
  const placeIds = [...new Set(pending.map((p) => p.place_id))];
  const names = new Map<string, string | null>();
  const owned = new Set<string>();
  if (placeIds.length > 0) {
    const [places, owners] = await Promise.all([
      readPlaces(admin, "id, name").in("id", placeIds),
      admin.from("place_members").select("place_id, expires_at").in("place_id", placeIds).eq("role", "owner").is("revoked_at", null),
    ]);
    if (places.error) {
      console.error(`[${source}] place names:`, places.error.message);
      return { error: `place_names: ${places.error.message}` };
    }
    for (const r of (places.data ?? []) as Array<{ id: string; name: string | null }>) names.set(r.id, r.name);
    if (owners.error) {
      console.error(`[${source}] place owners:`, owners.error.message);
      return { error: `place_owners: ${owners.error.message}` };
    }
    for (const r of (owners.data ?? []) as Array<{ place_id: string; expires_at: string }>) {
      if (isLiveManager({ revoked_at: null, expires_at: r.expires_at })) owned.add(r.place_id);
    }
  }
  return {
    pending: pending.map((p) => ({
      ...p,
      place_name: names.get(p.place_id) ?? null,
      whatsapp_url: whatsAppUrl(p.contact),
      place_has_owner: owned.has(p.place_id),
    })),
  };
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

/** How many decided requests the admin history shows. */
export const DECIDED_CAP = 50;

/** One request someone already approved or rejected (MESITA-7323). */
export type DecidedVerification = {
  id: string;
  place_id: string;
  place_name: string | null;
  name: string;
  role: string;
  status: "approved" | "rejected";
  reviewer_email: string | null;
  decision_note: string | null;
  decided_at: string;
};

/** The newest DECIDED_CAP decided requests, newest decision first, each with
 *  its place's name: the history under Admin › Verifications. */
export async function listDecidedVerifications(
  admin: SupabaseClient,
): Promise<{ decided: DecidedVerification[] } | { error: string }> {
  const { data, error } = await admin
    .from("place_verification_requests")
    .select("id, place_id, name, role, status, reviewer_email, decision_note, decided_at")
    .in("status", ["approved", "rejected"])
    .order("decided_at", { ascending: false })
    .limit(DECIDED_CAP);
  if (error) return { error: error.message };
  const rows = (data ?? []) as Omit<DecidedVerification, "place_name">[];
  const ids = [...new Set(rows.map((r) => r.place_id))];
  const names = new Map<string, string | null>();
  if (ids.length > 0) {
    const places = await readPlaces(admin, "id, name").in("id", ids);
    if (places.error) return { error: `place_names: ${places.error.message}` };
    for (const p of (places.data ?? []) as Array<{ id: string; name: string | null }>) names.set(p.id, p.name);
  }
  return { decided: rows.map((r) => ({ ...r, place_name: names.get(r.place_id) ?? null })) };
}

/** admin-verifications-list (MESITA-5674): the queue for the admin console,
 *  super-admin only. It lists; deciding stays in business-verification-decide. */
export async function handleAdminVerificationsList(req: Request): Promise<Response> {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const [result, decided] = await Promise.all([
    listPendingVerifications(ctx.admin, "admin-verifications-list"),
    listDecidedVerifications(ctx.admin),
  ]);
  if ("error" in result) return json({ ok: false, error: result.error }, 500);
  if ("error" in decided) return json({ ok: false, error: decided.error }, 500);
  return json({ ok: true, pending: result.pending, more: result.more, decided: decided.decided });
}

/** The `p_days` the approve RPC range-checks (1 to 730) and ignores: since
 *  MESITA-3179 a row is written with expires_at 'infinity', so ownership never
 *  expires and only revoked_at ends it. */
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

  const { data: pending, error: pendingErr } = await admin
    .from("place_verification_requests")
    .select("id")
    .eq("place_id", placeId)
    .eq("consumer_id", userId)
    .eq("status", "pending")
    .maybeSingle();
  if (pendingErr) return json({ ok: false, error: pendingErr.message }, 500);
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

  // The count and the insert run in one RPC under a lock on the guest, so
  // parallel requests cannot all pass the count (MESITA-6168).
  const { data, error } = await admin.rpc("place_verification_request_create", {
    p_place_id: placeId,
    p_consumer_id: userId,
    p_name: name,
    p_role: role,
    p_contact: whatsapp,
    p_note: note,
    p_max: REQUESTS_PER_DAY,
  });
  if (error) return json({ ok: false, error: error.message }, 500);
  const made = data as { ok?: boolean; code?: string; outcome?: string } | null;
  if (made?.code === "too_many_requests") {
    return json({ ok: false, code: "too_many_requests", error: "You can send three requests a day. Try again tomorrow." }, 429);
  }
  if (made?.ok !== true) return json({ ok: false, error: "The request could not be saved" }, 500);
  if (made.outcome === "already_pending") return json({ ok: true, outcome: "already_pending" });
  console.log(JSON.stringify({ fn: "business-verification-request", place_id: placeId, outcome: "pending" }));
  return json({ ok: true, outcome: "pending" });
}
