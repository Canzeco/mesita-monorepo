// The inbound line's daily cap per caller number (MESITA-6305).
//
// Anyone can ring Mesita's one number, and every call bills ElevenLabs and
// Twilio minutes. a3's first step (inbound_call_take → agent-caller-identify
// with expect "call") takes one slot of `inbound_calls_per_caller_day` for the
// caller before anything else runs. Over the cap, the tool fails and the
// workflow's only way on is the `capped` step: one fixed line, then hang up.
//
// The count is limit_take's (app_limits / app_limit_takes / app_limit_hits):
// the number is Pato's on Admin › Limits, every refusal is a row in
// app_limit_hits. The subject is a keyed hash of the caller's last 10 digits
// AND their local day, never the number in clear, so the count starts over
// at the caller's midnight rather than 24 h after their first call.
//
// decision: the caller's day is Mexico's (DEFAULT_ZONE, America/Mexico_City):
// Mesita's places and guests are in Mexico, and a number carries no zone.
// decision: a withheld or unreadable caller id shares one count, "withheld",
// so hiding the number does not lift the cap.
// decision: a take that cannot be asked (a database error) lets the call
// through, like the sign-in code's cap: a broken counter never silences the
// line for everyone.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type LimitSubject, limitSubjectHash, limitTake, type LimitTake } from "../core/limits.ts";
import { DEFAULT_ZONE, zoneDay } from "../core/local-time.ts";

export const INBOUND_CALL_LIMIT_KEY = "inbound_calls_per_caller_day" as const;

/** What a3 says, word for word, to a caller over the cap; then it hangs up. */
export const CAPPED_SAY =
  "Por hoy ya no puedo atender más llamadas de este número. Por favor llame mañana. Hasta luego.";

/** Whose count a call is: the caller's last 10 digits on their local day. */
export function inboundCallSubjectValue(tail: string, at: Date): string {
  const who = /^\d{10}$/.test(tail) ? tail : "withheld";
  return `inbound-call:${who}:${zoneDay(at, DEFAULT_ZONE)}`;
}

export async function inboundCallSubject(serviceKey: string, tail: string, at: Date): Promise<LimitSubject> {
  return await limitSubjectHash(serviceKey, inboundCallSubjectValue(tail, at));
}

/** The tool's answer to a take: 200 lets the call on, 429 sends it to the
 *  capped step. Only an explicit refusal refuses. */
export function inboundCallAnswer(take: LimitTake): { status: number; body: Record<string, unknown> } {
  if (take.status === "refused") {
    return { status: 429, body: { ok: false, kind: "capped", say: CAPPED_SAY } };
  }
  if (take.status === "failed") console.error(`[inbound-cap] the take could not be asked, call let through: ${take.error}`);
  return { status: 200, body: { ok: true } };
}

/** One take for this call. */
export async function takeInboundCall(
  admin: SupabaseClient,
  serviceKey: string,
  tail: string,
  at = new Date(),
): Promise<{ status: number; body: Record<string, unknown> }> {
  let take: LimitTake;
  try {
    take = await limitTake(admin, INBOUND_CALL_LIMIT_KEY, await inboundCallSubject(serviceKey, tail, at));
  } catch (e) {
    take = { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
  return inboundCallAnswer(take);
}
