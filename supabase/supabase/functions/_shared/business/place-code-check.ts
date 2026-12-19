// business-place-code-check's check (MESITA-3127, MESITA-5688): one try is
// spent, the typed code is compared with the stored one, and the right code
// is spent and approves the guest in one SQL function. While claim_calls_live is on, only a code
// a call said counts: a test code stored while calls were off is refused.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { VERIFICATION_DAYS } from "./place-verification.ts";
import { sendJoinAskEmail } from "./organization-emails.ts";
import { callsLive, CODE_TRIES, codeMatches } from "./place-call-code.ts";

const EXPIRED = { ok: false, code: "expired", error: "This code ended. Call the place again for a new one." };

const JOIN_REFUSED: Record<string, string> = {
  declined: "The owner declined your request. You can ask again 30 days after that.",
  limit: "This place has too many requests this month. Ask Mesita to check.",
};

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

  // Spend the code and approve in one transaction (MESITA-6168): only one
  // request can delete the row, and a failed approval puts the code back.
  const { data, error } = await admin.rpc("place_code_spend_and_approve", {
    p_place_id: placeId,
    p_consumer_id: user.id,
    p_code_hash: hash,
    p_days: VERIFICATION_DAYS,
  });
  if (error) return json({ ok: false, error: error.message }, 500);
  if ((data as { ok?: boolean } | null)?.ok !== true) return json(EXPIRED, 410);
  // MESITA-7447: the place has an owner. The code proves the person, and asks.
  const ask = (data as { ask?: string }).ask;
  console.log(JSON.stringify({ fn: "business-place-code-check", place_id: placeId, outcome: ask ?? "verified" }));
  if (ask === "waiting") {
    await sendJoinAskEmail(admin, { consumerId: user.id, placeId });
    return json({ ok: true, outcome: "asked" });
  }
  if (ask) return json({ ok: false, code: `join_${ask}`, error: JOIN_REFUSED[ask] ?? "The owner can't be asked right now." }, 409);
  return json({ ok: true, outcome: "verified" });
}
