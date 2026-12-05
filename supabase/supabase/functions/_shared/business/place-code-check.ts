// business-place-code-check's check (MESITA-3127, MESITA-5688): one try is
// spent, the typed code is compared with the stored one, and the right code
// is spent and writes the guest in. While claim_calls_live is on, only a code
// a call said counts: a test code stored while calls were off is refused.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { VERIFICATION_DAYS } from "./place-verification.ts";
import { callsLive, CODE_TRIES, codeMatches, spendCode } from "./place-call-code.ts";

const EXPIRED = { ok: false, code: "expired", error: "This code ended. Call the place again for a new one." };

/** Checks the six digits `code` the caller typed for this place. */
export async function checkPlaceCode(
  admin: SupabaseClient,
  user: { id: string },
  placeId: string,
  code: string,
): Promise<Response> {
  // One try is spent before the compare (place_take_code_try), so parallel
  // guesses each pay; null = no live code or no tries left.
  const { data: hash, error: tryErr } = await admin.rpc("place_take_code_try", {
    p_place_id: placeId,
    p_consumer_id: user.id,
    p_max: CODE_TRIES,
  });
  if (tryErr) return json({ ok: false, error: tryErr.message }, 500);
  if (typeof hash !== "string") return json(EXPIRED, 410);

  if (!(await codeMatches(await callsLive(admin), placeId, user.id, code, hash))) {
    const { data: left } = await admin.from("place_verification_codes").select("attempts")
      .eq("place_id", placeId).eq("consumer_id", user.id).maybeSingle();
    const triesLeft = Math.max(0, CODE_TRIES - (left?.attempts ?? CODE_TRIES));
    if (triesLeft === 0) return json(EXPIRED, 410);
    const tries = triesLeft === 1 ? "1 try left" : `${triesLeft} tries left`;
    return json({ ok: false, code: "wrong_code", tries_left: triesLeft, error: `That's not the code the call said. ${tries}.` }, 400);
  }

  // Spend the code first: only one request can delete the row.
  const { data: spent, error: delErr } = await spendCode(admin, placeId, user.id, hash);
  if (delErr) return json({ ok: false, error: delErr.message }, 500);
  if (!spent || spent.length === 0) return json(EXPIRED, 410);

  const { error } = await admin.rpc("place_verification_approve", {
    p_place_id: placeId,
    p_consumer_id: user.id,
    p_method: "phone_code",
    p_days: VERIFICATION_DAYS,
  });
  if (error) return json({ ok: false, error: error.message }, 500);
  console.log(JSON.stringify({ fn: "business-place-code-check", place_id: placeId, outcome: "verified" }));
  return json({ ok: true, outcome: "verified" });
}
