// Staff open a place's next Commerce account (MESITA-7123), only when the
// last one is settled and Google says the place is operating. It starts
// empty: no signature, no credit line, no debt, and the owner confirms Stripe
// again. One database call, commerce_account_open; its caller,
// admin-commerce-account-open, has already proved a super-admin.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";

const NOTE_MAX = 500;

/** What each refusal of commerce_account_open answers. */
const REFUSALS: Record<string, { status: number; error: string }> = {
  bad_request: { status: 400, error: "Bad request" },
  note_required: { status: 400, error: "Write a note saying why the place gets a new account" },
  not_found: { status: 404, error: "Place not found" },
  no_account: { status: 409, error: "This place never had a Commerce account. Its first one opens when it connects Stripe" },
  already_open: { status: 409, error: "This place already has an open Commerce account" },
  not_settled: { status: 409, error: "The last Commerce account is not settled yet" },
  place_closed: { status: 409, error: "This place is closed on Mesita" },
  not_operating: { status: 409, error: "Google doesn't say this place is open for business" },
};

export async function openCommerceAccount(
  admin: SupabaseClient,
  adminUser: { id: string },
  body: Record<string, unknown>,
  source: string,
): Promise<Response> {
  const refuse = (code: string, extra: Record<string, unknown> = {}) => {
    const r = REFUSALS[code] ?? REFUSALS.bad_request;
    return json({ ...extra, ok: false, code, error: r.error }, r.status);
  };
  if (!isUuid(body.place_id)) return refuse("bad_request");
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!note || note.length > NOTE_MAX) return refuse("note_required");

  const { data, error } = await admin.rpc("commerce_account_open", { p_place_id: body.place_id, p_admin: adminUser.id, p_note: note });
  if (error) return json({ ok: false, error: `commerce_account_open: ${error.message}` }, 500);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) return refuse(typeof res.code === "string" ? res.code : "bad_request", res);

  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId: body.place_id,
    actorUserId: adminUser.id,
    source,
    detail: { action: "open_commerce_account", note, commerce_account_id: res.commerce_account_id ?? null, number: res.number ?? null },
  });
  return json(res);
}
