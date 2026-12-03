// webhook-elevenlabs-post-call · applying a finished call (MESITA-5448): the
// outcome through reservation-call-outcome.ts, then the place-notes rewrite
// past the response.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { EFEnv } from "../core/auth.ts";
import { runInBackground } from "../core/background.ts";
import { applyCallResult, type CallResult, supabaseOutcomeStore } from "./reservation-call-outcome.ts";
import { phoneTail, placesByCallerLine } from "./agent-tools.ts";
import { callerNumber, placeCallKind, updatePlaceNotes } from "../places/place-notes.ts";
import { rowPlaceId } from "../places/place-id.ts";

const FN = "webhook-elevenlabs-post-call";

/**
 * Place notes (MESITA-3955): a finished call WITH A PLACE (a1 out; a3 in when
 * the caller's line is a place's, MESITA-4143) rewrites that place's notes
 * from its transcript; a group's shared desk rewrites each of its places'. Runs past the response and
 * never changes the call's outcome; a failure is logged and the notes stay.
 */
async function learnFromPlaceCall(
  admin: SupabaseClient,
  env: EFEnv,
  conversationId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const { data: settings } = await admin.from("app_config").select("agents_config").eq("id", 1).maybeSingle();
  const agents = ((settings?.agents_config as Record<string, unknown> | null)?.agents ?? null) as
    | Record<string, { id?: string } | undefined>
    | null;
  const kind = placeCallKind(data.agent_id, {
    a1: agents?.a1?.id?.trim(),
    a3: agents?.a3?.id?.trim(),
    a4: agents?.a4?.id?.trim(),
  });
  if (!kind) return;

  let placeIds: string[] = [];
  if (kind === "a1") {
    const t = await supabaseOutcomeStore(admin, env, FN).findByConversation(conversationId);
    const id = t ? rowPlaceId(t as unknown as Record<string, unknown>) : null;
    placeIds = id ? [id] : [];
  } else {
    // A guest's call to a3 has no place on its line and is skipped here.
    const tail = phoneTail(callerNumber(data));
    placeIds = tail.length >= 10 ? (await placesByCallerLine(admin, tail)).map((p) => p.id) : [];
  }
  if (placeIds.length === 0) {
    console.log(`[${FN}] ${conversationId} notes: no place for this ${kind} call`);
    return;
  }
  for (const placeId of placeIds) {
    const res = await updatePlaceNotes(admin, { placeId, conversationId, transcript: data.transcript });
    console.log(`[${FN}] ${conversationId} notes ${placeId}: ${JSON.stringify(res)}`);
  }
}

/** Applies a final call result to its ticket and answers the webhook. */
export async function applyPostCallEvent(
  admin: SupabaseClient,
  env: EFEnv,
  type: string,
  conversationId: string,
  result: CallResult,
  data: Record<string, unknown> | undefined,
): Promise<Response> {
  try {
    const applied = await applyCallResult(
      supabaseOutcomeStore(admin, env, FN),
      conversationId,
      result,
    );
    if (type === "post_call_transcription" && data) {
      runInBackground(learnFromPlaceCall(admin, env, conversationId, data));
    }
    console.log(`[${FN}] ${conversationId} ${type} → ${JSON.stringify(applied)}`);
    return applied.applied
      ? json({ ok: true, applied: true, leg: applied.leg, state: applied.state })
      : json({ ok: true, ignored: applied.reason });
  } catch (e) {
    console.error(`[${FN}] ${conversationId} apply failed: ${e instanceof Error ? e.message : e}`);
    return json({ ok: false, error: "apply failed" }, 500);
  }
}
