// webhook-elevenlabs-post-call · applying a finished call (MESITA-5448): the
// outcome through reservation-call-outcome.ts, then the place-notes rewrite
// past the response.
//
// Before that, the gate (MESITA-5565, MESITA-5620). A request with no
// readable ElevenLabs-Signature header is refused before anything is read.
// A signed one is checked against ELEVENLABS_WEBHOOK_SECRET and, when that
// does not open it, against the secret the sync saved when it created the
// workspace webhook (Vault, elevenlabs_post_call_webhook_secret, one read:
// MESITA-5623). Every
// request is counted in webhook_receipts as accepted or by the reason it was
// refused, which is what Admin › API health reads.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { EFEnv } from "../core/auth.ts";
import { runInBackground } from "../core/background.ts";
import {
  applyCallResult,
  supabaseOutcomeStore,
} from "./reservation-call-outcome.ts";
import type { CallResult } from "./call-result.ts";
import {
  parseElevenSignature,
  type SignatureVerdict,
  verifyElevenSignature,
} from "./call-signature.ts";
import { POST_CALL_DOOR_VERSION } from "./reservationist/post-call-webhook.ts";
import { AGENT_SECRET, readAgentSecret } from "../core/agent-secrets.ts";
import { phoneTail, placesByCallerLine } from "./agent-tools.ts";
import { callerNumber, placeCallKind, updatePlaceNotes } from "../places/place-notes.ts";
import { rowPlaceId } from "../places/place-id.ts";

const FN = "webhook-elevenlabs-post-call";

type PostCallGate =
  | SignatureVerdict
  | { ok: false; code: "not_configured" }
  /** The saved secret could not be read, so nobody knows if it would have opened. */
  | { ok: false; code: "config_read_failed"; error: string };

/**
 * Is this request signed by ElevenLabs? `secrets` are tried in order; blanks
 * and repeats are skipped. None at all is `not_configured`. A signature that
 * matches a secret but is too old is `stale_event`, not `bad_signature`.
 */
export async function checkPostCallSignature(
  raw: string,
  header: string | null,
  secrets: string[],
  nowSec: number,
): Promise<PostCallGate> {
  const known = [...new Set(secrets.map((s) => s.trim()).filter(Boolean))];
  if (known.length === 0) return { ok: false, code: "not_configured" };
  let stale = false;
  for (const secret of known) {
    const verdict = await verifyElevenSignature(raw, header, secret, nowSec);
    if (verdict.ok) return verdict;
    if (verdict.code === "stale_event") stale = true;
  }
  return { ok: false, code: stale ? "stale_event" : "bad_signature" };
}

/** The gate against the live secrets. No signature header, or one that does
 *  not parse, is refused with no read at all. Then the env secret, and the
 *  saved one (one read) only when that did not open it. A read that fails is
 *  its own answer: it is not "no secret", and it is not a bad signature. */
export async function postCallGate(
  admin: SupabaseClient,
  raw: string,
  header: string | null,
  nowSec: number,
): Promise<PostCallGate> {
  if (!parseElevenSignature(header)) return { ok: false, code: "bad_signature" };
  const envSecret = (Deno.env.get("ELEVENLABS_WEBHOOK_SECRET") ?? "").trim();
  if (envSecret) {
    const first = await checkPostCallSignature(raw, header, [envSecret], nowSec);
    if (first.ok) return first;
  }
  const saved = await readAgentSecret(admin, AGENT_SECRET.postCall);
  if (!saved.ok) return { ok: false, code: "config_read_failed", error: saved.error };
  return checkPostCallSignature(raw, header, [envSecret, saved.secret], nowSec);
}

/** The door's answer to a request the gate refused, logged under its code.
 *  503 is ours to fix and ElevenLabs tries again; 400 is the request's. */
export function refusePostCall(gate: Exclude<PostCallGate, { ok: true }>): Response {
  if (gate.code === "config_read_failed") {
    console.error(`[${FN}] ${gate.code}: ${gate.error}`);
    return json({ ok: false, code: gate.code, error: "the post-call webhook secret could not be read" }, 503);
  }
  console.error(`[${FN}] ${gate.code}`);
  return gate.code === "not_configured"
    ? json({ ok: false, code: gate.code, error: "no post-call webhook secret is set" }, 503)
    : json({ ok: false, code: gate.code }, 400);
}

/** Anything but a POST: 405, with the door's version for sync-agents.sh. */
export function postCallMethodNotAllowed(): Response {
  return json({ ok: false, error: "Method not allowed", door: POST_CALL_DOOR_VERSION }, 405);
}

/** Count one request in webhook_receipts, past the response. Never changes
 *  the answer: a failed count is a log line. */
export function recordReceipt(admin: SupabaseClient, outcome: string): void {
  runInBackground((async () => {
    const { error } = await admin.rpc("webhook_receipt_record", { p_webhook: FN, p_outcome: outcome });
    if (error) console.error(`[${FN}] receipt ${outcome} not recorded: ${error.message}`);
  })());
}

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
