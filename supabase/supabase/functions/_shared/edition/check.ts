// The Edition checks (MESITA-6908): what a person uploads or types by hand is
// sent to OpenAI's moderation before it is stored or shown, and refused when
// OpenAI flags a category Admin › Settings › Places › Edition has switched on.
//
// The doors that call this are the hand edits and nothing else: a place's
// photo upload and profile save from Business, a guest's profile save, the
// guest's own "Use my Instagram photo", and an organization's logo. Create, Enrich, Fast Update and
// Deep Update never do (edition-callers.test.ts pins the list).
//
// If the check cannot run (no key, OpenAI down, a timeout), the edit is
// refused with "Try again", never let through. Every refusal leaves one row
// in edition_refusals: who, which place, which door, which check, the
// categories, when. Never the photo, never the text.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { moderate, type ModerationCategory, type ModerationInput, type ModerationResult } from "../integrations/openai/moderation.ts";
import { type EditionConfig, loadEditionConfig } from "./edition-config.ts";

type EditionDoor = "place-photo" | "place-text" | "guest-photo" | "guest-text" | "guest-instagram-photo" | "organization-logo";
type CheckKind = "photo" | "text";

export type CheckVerdict =
  | { outcome: "pass" }
  | { outcome: "refused"; categories: ModerationCategory[] }
  | { outcome: "unavailable"; reason: string };

type CheckContext = { door: EditionDoor; userId: string | null; placeId: string | null };

export type CheckDeps = {
  /** The settings, when the caller already loaded them. */
  config?: EditionConfig;
  moderateImpl?: (input: ModerationInput) => Promise<ModerationResult>;
};

/** The most text one check sends: a Presentation is 2,000 characters. */
const TEXT_MAX = 8000;

async function record(admin: SupabaseClient, ctx: CheckContext, kind: CheckKind, verdict: CheckVerdict): Promise<void> {
  if (verdict.outcome === "pass") return;
  try {
    const { error } = await admin.from("edition_refusals").insert({
      user_id: ctx.userId,
      place_id: ctx.placeId,
      door: ctx.door,
      check_kind: kind,
      outcome: verdict.outcome,
      categories: verdict.outcome === "refused" ? verdict.categories : [],
    });
    if (error) console.error(`[edition] refusal not recorded: ${error.message}`);
  } catch (e) {
    console.error(`[edition] refusal not recorded: ${e instanceof Error ? e.message : String(e)}`);
  }
  console.log("edition_check", JSON.stringify({ ...ctx, kind, ...verdict }));
}

async function run(
  admin: SupabaseClient,
  ctx: CheckContext,
  kind: CheckKind,
  input: ModerationInput,
  deps: CheckDeps,
): Promise<CheckVerdict> {
  const config = deps.config ?? await loadEditionConfig(admin);
  const on = kind === "photo" ? config.check_photos : config.check_text;
  // Switched off, or nothing is refused: no call is made.
  if (!on || config.refused_categories.length === 0) return { outcome: "pass" };
  let res: ModerationResult;
  try {
    res = await (deps.moderateImpl ?? moderate)(input);
  } catch (e) {
    res = { ok: false, reason: e instanceof Error ? e.message : "threw" };
  }
  const hit = res.ok ? res.flagged.filter((c) => config.refused_categories.includes(c)) : [];
  const verdict: CheckVerdict = !res.ok
    ? { outcome: "unavailable", reason: res.reason }
    : hit.length > 0
    ? { outcome: "refused", categories: hit }
    : { outcome: "pass" };
  await record(admin, ctx, kind, verdict);
  return verdict;
}

/** One hand-uploaded photo, before it is stored or shown. */
export function checkPhoto(
  admin: SupabaseClient,
  ctx: CheckContext,
  photo: { bytes: Uint8Array; mime: string },
  deps: CheckDeps = {},
): Promise<CheckVerdict> {
  return run(admin, ctx, "photo", { kind: "photo", ...photo }, deps);
}

/** The text a person typed, in one call. Empty text makes no call. */
export function checkText(
  admin: SupabaseClient,
  ctx: CheckContext,
  texts: ReadonlyArray<string | null | undefined>,
  deps: CheckDeps = {},
): Promise<CheckVerdict> {
  const text = texts.map((t) => (typeof t === "string" ? t.trim() : "")).filter(Boolean).join("\n").slice(0, TEXT_MAX);
  if (!text) return Promise.resolve({ outcome: "pass" });
  return run(admin, ctx, "text", { kind: "text", text }, deps);
}

/** The one plain line a refused person reads; null when the edit passed. */
export function refusalResponse(kind: CheckKind, verdict: CheckVerdict): Response | null {
  if (verdict.outcome === "pass") return null;
  if (verdict.outcome === "refused") {
    return kind === "photo"
      ? json({ ok: false, code: "photo_refused", error: "This photo can't be used. Try another one." }, 422)
      : json({ ok: false, code: "text_refused", error: "This text can't be used. Change it and try again." }, 422);
  }
  return kind === "photo"
    ? json({ ok: false, code: "photo_check_unavailable", error: "Couldn't check this photo. Try again." }, 503)
    : json({ ok: false, code: "text_check_unavailable", error: "Couldn't check this text. Try again." }, 503);
}
