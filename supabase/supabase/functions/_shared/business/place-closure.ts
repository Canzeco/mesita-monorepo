// Mesita closes a place (MESITA-5579, Genesis A5 build task 2). A place that
// closes owes Mesita, in money, the credit its guests hold there, at face
// value. Closing stops sales through Mesita's two switches (admin-offers.ts,
// MESITA-5557), set in the same transaction as the closed stamp; the
// statement is what the place owes and each guest's balance. No money moves
// and nothing is collected here.
//
// Both bodies are one database call: admin_close_place and
// admin_place_closure_statement (20270126092000_place_closure.sql). The
// callers, admin-place-close and admin-place-closure-statement-get, have
// already proved a super-admin.
//
// MESITA-5906: reopening is its own action, admin-place-reopen
// (admin_reopen_place): it clears the three closure columns and leaves
// Mesita's two switches off; Admin turns each back on afterwards with
// admin-place-offers-set, which refuses a place while it is closed.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";

const CLOSURE_NOTE_MAX = 500;

type ClosureWrite = { placeId: string; note: string };
type ClosureRefusal = { code: "bad_request" | "note_required"; error: string };

/** Pure: the close body as a write, or why not. The note says why Mesita
 *  closed the place; it is required. */
export function parseClosePlace(body: Record<string, unknown>): ClosureWrite | ClosureRefusal {
  if (!isUuid(body.place_id)) return { code: "bad_request", error: "place_id is required" };
  const raw = body.note;
  if (raw !== undefined && raw !== null && typeof raw !== "string") return { code: "bad_request", error: "note is text" };
  const note = typeof raw === "string" ? raw.trim() : "";
  if (!note) return { code: "note_required", error: "Write a note saying why the place is closed" };
  if (note.length > CLOSURE_NOTE_MAX) return { code: "bad_request", error: `The note is at most ${CLOSURE_NOTE_MAX} characters` };
  return { placeId: body.place_id, note };
}

/** HTTP status of each refusal the close and reopen RPCs answer. */
export function closeRefusalStatus(code: unknown): number {
  if (code === "not_found") return 404;
  if (code === "already_closed" || code === "not_closed" || code === "refund_live") return 409;
  return 400;
}

/** Pure: the reopen body as a write, or why not. The note says why Mesita
 *  reopens the place; it is required, as for a close. */
export function parseReopenPlace(body: Record<string, unknown>): ClosureWrite | ClosureRefusal {
  if (!isUuid(body.place_id)) return { code: "bad_request", error: "place_id is required" };
  const raw = body.note;
  if (raw !== undefined && raw !== null && typeof raw !== "string") return { code: "bad_request", error: "note is text" };
  const note = typeof raw === "string" ? raw.trim() : "";
  if (!note) return { code: "note_required", error: "Write a note saying why the place reopens" };
  if (note.length > CLOSURE_NOTE_MAX) return { code: "bad_request", error: `The note is at most ${CLOSURE_NOTE_MAX} characters` };
  return { placeId: body.place_id, note };
}

/** Reopens one closed place (MESITA-5906) and answers the RPC's row: the
 *  closure cleared, Mesita's switches as they stand (still off). */
export async function reopenPlace(
  admin: SupabaseClient,
  adminUser: { id: string },
  body: Record<string, unknown>,
  source: string,
): Promise<Response> {
  const w = parseReopenPlace(body);
  if ("code" in w) return json({ ok: false, code: w.code, error: w.error }, 400);

  const { data, error } = await admin.rpc("admin_reopen_place", { p_place_id: w.placeId, p_admin: adminUser.id, p_note: w.note });
  if (error) return json({ ok: false, error: `admin_reopen_place: ${error.message}` }, 500);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) {
    const code = typeof res.code === "string" ? res.code : "bad_request";
    const message = code === "not_found"
      ? "Place not found"
      : code === "not_closed"
      ? "This place is not closed"
      : code === "refund_live"
      ? "A refund ticket is open for this place. Finish it or cancel it first."
      : code === "note_required"
      ? "Write a note saying why the place reopens"
      : "Bad request";
    return json({ ...res, ok: false, code, error: message }, closeRefusalStatus(code));
  }

  console.log(`[${source}]`, JSON.stringify({ place_id: w.placeId, by: adminUser.id, was_closed_at: res.was_closed_at }));
  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId: w.placeId,
    actorUserId: adminUser.id,
    source,
    detail: { action: "reopen_place", note: w.note, was_closed_at: res.was_closed_at ?? null },
  });
  return json(res);
}

/** Closes one place and answers the stamp as stored. */
export async function closePlace(
  admin: SupabaseClient,
  adminUser: { id: string },
  body: Record<string, unknown>,
  source: string,
): Promise<Response> {
  const w = parseClosePlace(body);
  if ("code" in w) return json({ ok: false, code: w.code, error: w.error }, 400);

  const { data, error } = await admin.rpc("admin_close_place", { p_place_id: w.placeId, p_admin: adminUser.id, p_note: w.note });
  if (error) return json({ ok: false, error: `admin_close_place: ${error.message}` }, 500);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) {
    const code = typeof res.code === "string" ? res.code : "bad_request";
    const message = code === "not_found"
      ? "Place not found"
      : code === "already_closed"
      ? "This place is already closed"
      : code === "note_required"
      ? "Write a note saying why the place is closed"
      : "Bad request";
    return json({ ...res, ok: false, code, error: message }, closeRefusalStatus(code));
  }

  console.log(`[${source}]`, JSON.stringify({ place_id: w.placeId, by: adminUser.id, closed_at: res.closed_at }));
  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId: w.placeId,
    actorUserId: adminUser.id,
    source,
    detail: { action: "close_place", note: w.note, admin_vouchers_off: true, admin_pay_off: true },
  });
  return json(res);
}

/** The statement of what a place owes on closure, in this server's Stripe
 *  mode. Readable before the place is closed. */
export async function readClosureStatement(
  admin: SupabaseClient,
  placeId: unknown,
  livemode: boolean,
): Promise<Response> {
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id is required" }, 400);
  const { data, error } = await admin.rpc("admin_place_closure_statement", { p_place_id: placeId, p_livemode: livemode });
  if (error) return json({ ok: false, error: `admin_place_closure_statement: ${error.message}` }, 500);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) {
    if (res.code === "not_found") return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    return json({ ok: false, code: "bad_request", error: "Bad request" }, 400);
  }
  return json(res);
}
