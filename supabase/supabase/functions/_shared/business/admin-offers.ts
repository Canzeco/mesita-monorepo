// Mesita's offers override (MESITA-5557, Genesis M "Offers override"; A5
// build task 2): two switches above the owner's, on the place's settings
// row. `admin_vouchers_off` stops every voucher sale at the place
// (moneyState reads it, so every surface and the buy door agree);
// `admin_pay_off` stops Pay Bill (the bill-open gate,
// pay-bill-refusals.ts payBillOff). The owner's switches are never written
// here, so clearing one returns the place to the owner's own settings.
//
// The body behind admin-place-offers-set, its one writer. The write reaches
// place_settings through place-doc.ts (writePlaceSwitches), the table's door.
//
// MESITA-5906: a closed place (places.closed_at, admin_close_place) is
// refused, place_closed 409: its switches stay as the close left them until
// admin-place-reopen clears the closure. The database holds the same rule
// for every writer (trigger place_settings_closed_guard), so a close that
// commits between this read and the write is refused there too.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { writePlaceSwitches } from "../places/place-doc.ts";
import { readPlaces } from "../places/place-read.ts";
import { isCommerceEndedError } from "./commerce-accounts.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";

const ADMIN_OFFERS_NOTE_MAX = 500;
export const ADMIN_OFFERS_COLUMNS = "admin_vouchers_off, admin_pay_off, admin_offers_by, admin_offers_at, admin_offers_note";

/** What one write asks for: either switch or both, and the note. */
type AdminOffersWrite = { placeId: string; vouchersOff?: boolean; payOff?: boolean; note: string | null };
type AdminOffersRefusal = { code: "bad_request" | "note_required"; error: string };

/** MESITA-5906: what a closed place's refusal says. */
const PLACE_CLOSED_ERROR = "This place is closed. Reopen it before changing its sales.";

/** Pure: true when a database error is the closed-place guard's refusal
 *  (internal.place_settings_closed_guard raises "place_closed: ..."). */
export function isPlaceClosedError(message: string | null | undefined): boolean {
  return typeof message === "string" && message.startsWith("place_closed");
}

/** MESITA-7124: what the same guard's other refusal says: the place's last
 *  Commerce account ended. */
const COMMERCE_ENDED_ERROR = "This place's Commerce account ended. Open a new one before turning its sales on.";

/** The two switches and their stamp, as the admin console reads them. */
type AdminOffersView = {
  place_id: string;
  admin_vouchers_off: boolean;
  admin_pay_off: boolean;
  by: string | null;
  at: string | null;
  note: string | null;
};

/** Pure: the body as a write, or why not. A switch is a boolean or absent
 *  (absent leaves it as it is); at least one is given. Switching one OFF
 *  needs a note (the reason Mesita stopped the place's sales); clearing
 *  takes one or none. */
export function parseAdminOffers(body: Record<string, unknown>): AdminOffersWrite | AdminOffersRefusal {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return { code: "bad_request", error: "place_id is required" };
  const { vouchers_off: vouchersOff, pay_off: payOff, note: rawNote } = body;
  for (const v of [vouchersOff, payOff]) {
    if (v !== undefined && typeof v !== "boolean") return { code: "bad_request", error: "vouchers_off and pay_off are booleans" };
  }
  if (vouchersOff === undefined && payOff === undefined) return { code: "bad_request", error: "Send vouchers_off, pay_off or both" };
  if (rawNote !== undefined && rawNote !== null && typeof rawNote !== "string") return { code: "bad_request", error: "note is text" };
  const note = typeof rawNote === "string" && rawNote.trim() !== "" ? rawNote.trim() : null;
  if (note && note.length > ADMIN_OFFERS_NOTE_MAX) return { code: "bad_request", error: `The note is at most ${ADMIN_OFFERS_NOTE_MAX} characters` };
  if ((vouchersOff === true || payOff === true) && !note) return { code: "note_required", error: "Write a note saying why this is switched off" };
  return {
    placeId,
    ...(typeof vouchersOff === "boolean" ? { vouchersOff } : {}),
    ...(typeof payOff === "boolean" ? { payOff } : {}),
    note,
  };
}

/** Pure: the columns one write sets. Only the switches sent, and the stamp
 *  (who, when and the note) of this write, except when the write switches
 *  nothing off while a switch is still off after it: that clearing keeps the
 *  other switch's reason, so the stamp and the note stay as they were. */
export function adminOffersStamp(
  w: AdminOffersWrite,
  adminId: string,
  nowIso: string,
  current?: Record<string, unknown> | null,
): Record<string, unknown> {
  const switches = {
    ...(w.vouchersOff === undefined ? {} : { admin_vouchers_off: w.vouchersOff }),
    ...(w.payOff === undefined ? {} : { admin_pay_off: w.payOff }),
  };
  const switchesOff = w.vouchersOff === true || w.payOff === true;
  const stillOff = (w.vouchersOff ?? current?.admin_vouchers_off === true) || (w.payOff ?? current?.admin_pay_off === true);
  if (!switchesOff && stillOff) return switches;
  return { ...switches, admin_offers_by: adminId, admin_offers_at: nowIso, admin_offers_note: w.note };
}

/** Pure: a settings row (or none) as the view. */
export function adminOffersView(placeId: string, row: Record<string, unknown> | null): AdminOffersView {
  return {
    place_id: placeId,
    admin_vouchers_off: row?.admin_vouchers_off === true,
    admin_pay_off: row?.admin_pay_off === true,
    by: typeof row?.admin_offers_by === "string" ? row.admin_offers_by : null,
    at: typeof row?.admin_offers_at === "string" ? row.admin_offers_at : null,
    note: typeof row?.admin_offers_note === "string" ? row.admin_offers_note : null,
  };
}

/** Sets the switches for one place and answers them as stored. The caller
 *  (admin-place-offers-set) has already proved a super-admin. */
export async function setAdminOffers(
  admin: SupabaseClient,
  adminUser: { id: string },
  body: Record<string, unknown>,
  source: string,
  nowIso: string = new Date().toISOString(),
): Promise<Response> {
  const w = parseAdminOffers(body);
  if ("code" in w) return json({ ok: false, code: w.code, error: w.error }, 400);

  const place = await readPlaces(admin, "id, closed_at", { raw: true }).eq("id", w.placeId).maybeSingle();
  if (place.error) return json({ ok: false, error: `place_read: ${place.error.message}` }, 500);
  if (!place.data) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  // MESITA-5906: a closed place stays closed until it is reopened.
  if (typeof (place.data as { closed_at?: unknown }).closed_at === "string") {
    return json({ ok: false, code: "place_closed", error: PLACE_CLOSED_ERROR }, 409);
  }

  const current = await admin.from("place_settings").select(ADMIN_OFFERS_COLUMNS).eq("place_id", w.placeId).maybeSingle();
  if (current.error) return json({ ok: false, error: `place_settings: ${current.error.message}` }, 500);

  const { error } = await writePlaceSwitches(admin, w.placeId, adminOffersStamp(w, adminUser.id, nowIso, current.data as Record<string, unknown> | null));
  if (error && isPlaceClosedError(error.message)) return json({ ok: false, code: "place_closed", error: PLACE_CLOSED_ERROR }, 409);
  if (error && isCommerceEndedError(error.message)) return json({ ok: false, code: "commerce_account_terminated", error: COMMERCE_ENDED_ERROR }, 409);
  if (error) return json({ ok: false, error: `place_settings: ${error.message}` }, 500);

  const read = await admin.from("place_settings").select(ADMIN_OFFERS_COLUMNS).eq("place_id", w.placeId).maybeSingle();
  if (read.error) return json({ ok: false, error: `place_settings: ${read.error.message}` }, 500);
  const view = adminOffersView(w.placeId, read.data as Record<string, unknown> | null);

  console.log(`[${source}]`, JSON.stringify({ place_id: w.placeId, by: adminUser.id, admin_vouchers_off: view.admin_vouchers_off, admin_pay_off: view.admin_pay_off }));
  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId: w.placeId,
    actorUserId: adminUser.id,
    source,
    detail: {
      action: "offers_override",
      ...(w.vouchersOff === undefined ? {} : { admin_vouchers_off: w.vouchersOff }),
      ...(w.payOff === undefined ? {} : { admin_pay_off: w.payOff }),
      note: w.note,
    },
  });
  return json({ ok: true, ...view });
}
