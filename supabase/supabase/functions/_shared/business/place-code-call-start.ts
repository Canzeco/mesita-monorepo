// business-place-code-call's call (MESITA-5448): the place checks, the
// daily call slot, the stored code and the Twilio call that says it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { isLiveManager, MANAGER_COLUMNS, managerRow, type ManagerRow } from "./place-access.ts";
import { maskPhone } from "./place-verification.ts";
import { claimCallMode, CODE_MINUTES, dropCode, newCode, placeCodeCall, storeCode, TEST_CODE, toE164 } from "./place-call-code.ts";
import { readPlaces } from "../places/place-read.ts";
import { readOutcome } from "../core/rpc-outcome.ts";

/** Calls the place's listing phone with a new code for this caller. */
export async function callPlaceCode(
  admin: SupabaseClient,
  user: AuthedUser,
  placeId: string,
  /** MESITA-7447: the caller knows the place has an owner and asks to join. */
  join = false,
): Promise<Response> {
  const { data: place, error: placeErr } = await readPlaces(admin, "id, state, phone")
    .eq("id", placeId)
    .maybeSingle();
  if (placeErr) return json({ ok: false, error: placeErr.message }, 500);
  if (!place || (place.state !== "active" && place.state !== "paused")) {
    return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  }
  const to = toE164(place.phone);
  if (!to) return json({ ok: false, code: "no_phone", error: "This place has no phone to call" }, 400);

  try {
    if (isLiveManager(await managerRow(admin, placeId, user.id))) return json({ ok: true, outcome: "already_owner" });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }

  // Someone else holds the owner seat (MESITA-3155): no code and no call,
  // unless the caller asks to join. The right code then asks the owner.
  const { data: seats, error: seatErr } = await admin
    .from("place_members")
    .select(MANAGER_COLUMNS)
    .eq("place_id", placeId)
    .eq("role", "owner")
    .is("revoked_at", null)
    .neq("consumer_id", user.id);
  if (seatErr) return json({ ok: false, error: seatErr.message }, 500);
  if (((seats ?? []) as ManagerRow[]).some((r) => isLiveManager(r))) {
    if (join) {
      const { data: asked, error: askErr } = await admin.from("place_join_requests").select("status, created_at, decided_at")
        .eq("place_id", placeId).eq("consumer_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (askErr) return json({ ok: false, error: askErr.message }, 500);
      const recent = (iso: string | null) => iso !== null && Date.parse(iso) > Date.now() - 30 * 86_400_000;
      // Already asked: the request stands, and a second proof adds nothing.
      if (asked?.status === "waiting" && recent(asked.created_at)) return json({ ok: true, outcome: "asked" });
      if (asked?.status === "declined" && recent(asked.decided_at)) {
        return json({ ok: false, code: "join_declined", error: "The owner declined your request. You can ask again 30 days after that." }, 409);
      }
    } else return json({ ok: false, code: "claimed", error: "Someone else already runs this place on Mesita. If that's wrong, report it to Mesita." }, 409);
  }

  // Real calls are the claim_calls_live flag, read now (MESITA-5688). The
  // daily call limit guards the place's phone; with calls off nothing dials,
  // so the test code never spends a slot (MESITA-3594).
  const mode = await claimCallMode(admin, user);
  const live = mode === "live";
  // Calls off: only a super-admin gets the test code; anyone else is sent to
  // the hand check, which both claim forms open on call_failed (MESITA-8225).
  // The owner reads "Answered the phone at <place>" on a request to join, so
  // the test code never stands for that proof, not even a super-admin's.
  if (mode === "off" || (join && !live)) return json({ ok: false, code: "call_failed", error: "We couldn't call this place. Ask Mesita to check by hand." }, 502);
  if (live) {
    const { data: slot, error: slotErr } = await admin.rpc("place_take_verification_send", {
      p_place_id: placeId,
      p_consumer_id: user.id,
      p_channel: "call",
    });
    if (slotErr) return json({ ok: false, error: slotErr.message }, 500);
    if (!readOutcome(slot).ok) {
      return json({ ok: false, code: "too_many_calls", error: "No more calls to this place today. Try tomorrow, or ask Mesita to check by hand." }, 429);
    }
  }

  const code = live ? newCode() : TEST_CODE;
  const { error: codeErr } = await storeCode(admin, placeId, user.id, code, live ? "live" : "test");
  if (codeErr) return json({ ok: false, error: codeErr.message }, 500);

  if (!live) {
    console.log(JSON.stringify({ fn: "business-place-code-call", place_id: placeId, outcome: "test_code" }));
    return json({ ok: true, outcome: "calling", masked_phone: maskPhone(place.phone), minutes: CODE_MINUTES, test: true });
  }

  const call = await placeCodeCall(to, code);
  if (!call.ok) {
    console.error(JSON.stringify({ fn: "business-place-code-call", place_id: placeId, outcome: "call_failed", error: call.error }));
    await dropCode(admin, placeId, user.id);
    return json({ ok: false, code: "call_failed", error: "We couldn't call this place. Ask Mesita to check by hand." }, 502);
  }
  console.log(JSON.stringify({ fn: "business-place-code-call", place_id: placeId, outcome: "calling", call_sid: call.sid }));
  return json({ ok: true, outcome: "calling", masked_phone: maskPhone(place.phone), minutes: CODE_MINUTES, test: false });
}
