// A place's saved partner code (MESITA-6554). Pato, 2026-12-09: the owner
// should not type the code at every Premier checkout. The first valid code
// the owner enters for a place is saved to that place (place_partner_codes,
// one row per place); a later valid one replaces it; Remove deletes it.
//
// Who saves: the place's owner (or a super-admin at the Business door), and
// only a code that checks ok for them there (code.ts checkPartnerCode, so an
// owner never saves their own code). Saved by business-partner-code-check
// with `save: true`, and by a Premier start that was sent a valid code by
// the owner (so the phone's Upgrade page saves it too).
//
// Who uses it: every Premier start for that place whose caller is its live
// owner and that was sent no code (refill-checkout.ts startRefill). The start
// checks it again like a typed one: a saved code that expired, was turned off
// or became the owner's own is skipped, at the list price the code-less
// screen showed (a screen showing the discount sends the code itself, and a
// sent code's refusal stops the start). A guest sponsoring an unowned
// place never gets it. Yearly subscriptions (premier_subscriptions) take no
// partner code at all, saved or typed.
//
// The reads (business-premier-get, consumer-premier-refill-get) answer it for
// the owner with its check now: { code, status, discount_percent? }.
//
// This file is the only writer of place_partner_codes. Behind
// genesis_partners: the callers read the flag first.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { canManage, ownerOnly, placeAccess } from "../business/place-access.ts";
import { isUuid } from "../places/place-id.ts";
import { answerPartnerCodeCheck, checkPartnerCode, PARTNER_CODE_RE, type PartnerCodeRefusal } from "./code.ts";
import { partnersNotAvailable } from "./reads.ts";

/** The saved code as a read answers it. */
export type SavedPartnerCode = {
  code: string;
  /** The check now, for this owner and this place. */
  status: "ok" | PartnerCodeRefusal;
  /** With status ok: what it takes off. */
  discount_percent?: number;
};

/** The code saved for a place, or null. Throws on a failed read. */
export async function readSavedCode(admin: SupabaseClient, placeId: string): Promise<string | null> {
  const { data, error } = await admin.from("place_partner_codes").select("code").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_partner_codes: ${error.message}`);
  const code = (data as { code?: unknown } | null)?.code;
  return typeof code === "string" && PARTNER_CODE_RE.test(code) ? code : null;
}

/** Saves `code` (already checked ok for the owner) for the place, replacing
 *  any earlier one. Throws on a failed write. */
export async function saveCode(admin: SupabaseClient, placeId: string, code: string): Promise<void> {
  if (!PARTNER_CODE_RE.test(code)) throw new Error("place_partner_codes: malformed code");
  const { error } = await admin
    .from("place_partner_codes")
    .upsert({ place_id: placeId, code, saved_at: new Date().toISOString() }, { onConflict: "place_id" });
  if (error) throw new Error(`place_partner_codes: ${error.message}`);
}

/** Removes the place's saved code; nothing already paid changes. Throws on
 *  a failed write. */
export async function removeSavedCode(admin: SupabaseClient, placeId: string): Promise<void> {
  const { error } = await admin.from("place_partner_codes").delete().eq("place_id", placeId);
  if (error) throw new Error(`place_partner_codes: ${error.message}`);
}

/** The place's saved code with its check now for this owner, or null when
 *  none is saved. A failed read answers null: the page then shows the empty
 *  field, and the start reads it again on its own. */
export async function readSavedCodeView(
  admin: SupabaseClient,
  placeId: string,
  ownerId: string,
  now: number = Date.now(),
): Promise<SavedPartnerCode | null> {
  try {
    const code = await readSavedCode(admin, placeId);
    if (!code) return null;
    const check = await checkPartnerCode(admin, { code, payerId: ownerId, placeId }, now);
    return check.status === "ok"
      ? { code: check.code, status: "ok", discount_percent: check.discountPercent }
      : { code, status: check.status };
  } catch (err) {
    console.error(`[saved-code] ${placeId}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** The Business door's place access for a save or a remove: owner or
 *  super-admin (canManage), else 403 owner_only; a failed read is a 500. */
async function mayKeepCode(admin: SupabaseClient, user: AuthedUser, placeId: string): Promise<Response | null> {
  try {
    const access = await placeAccess(admin, user, placeId);
    return access && canManage(access.role) ? null : ownerOnly();
  } catch (err) {
    console.error(`[business-partner-code-check] access: ${err instanceof Error ? err.message : String(err)}`);
    return json({ ok: false, error: "Couldn't check your access. Try again." }, 500);
  }
}

/** business-partner-code-check's whole reply (MESITA-5716, MESITA-6554).
 *  Without `save` or `remove` it is the plain check (code.ts
 *  answerPartnerCodeCheck), which writes nothing.
 *
 *  { code, place_id, save: true, list_cents? }
 *      the check; when it answers ok the code is saved for the place and
 *      the answer adds `saved: true`. Owner (or super-admin) only:
 *      403 owner_only before any check.
 *  { place_id, remove: true }
 *      the place's saved code is removed: 200 { ok: true, removed: true }.
 *      Owner only. Purchases already paid keep their code.
 *  Both: 400 invalid without a place id, 404 not_available with
 *  genesis_partners off. */
export async function answerBusinessPartnerCode(
  admin: SupabaseClient,
  user: AuthedUser,
  body: Record<string, unknown>,
): Promise<Response> {
  const fn = "business-partner-code-check";
  const save = body.save === true;
  const remove = body.remove === true;
  if (!save && !remove) return await answerPartnerCodeCheck(admin, user, body, fn);

  if (!(await flagOn(admin, "genesis_partners"))) return partnersNotAvailable();
  const placeId = body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  const refused = await mayKeepCode(admin, user, placeId);
  if (refused) return refused;

  if (remove) {
    try {
      await removeSavedCode(admin, placeId);
    } catch (err) {
      console.error(`[${fn}] remove: ${err instanceof Error ? err.message : String(err)}`);
      return json({ ok: false, error: "Couldn't remove the code. Try again." }, 500);
    }
    console.log(`[${fn}] saved_code_removed`, JSON.stringify({ place_id: placeId }));
    return json({ ok: true, removed: true });
  }

  const checked = await answerPartnerCodeCheck(admin, user, body, fn);
  if (checked.status !== 200) return checked;
  const answer = await checked.json() as Record<string, unknown>;
  if (answer.ok !== true || typeof answer.partner_code !== "string") return json(answer);
  try {
    await saveCode(admin, placeId, answer.partner_code);
  } catch (err) {
    // The code is good; only keeping it failed. The page says it was not saved.
    console.error(`[${fn}] save: ${err instanceof Error ? err.message : String(err)}`);
    return json({ ...answer, saved: false });
  }
  console.log(`[${fn}] saved_code_saved`, JSON.stringify({ place_id: placeId }));
  return json({ ...answer, saved: true });
}
