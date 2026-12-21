// Mesita Business's own face for a person (MESITA-7576, Pato, 2026-12-20: "the
// only thing shared must be the auth token and nothing else"): the first name,
// last name and photo a person shows in Business, in `business_profiles`,
// never the guest profile in `consumers`. Absent until set; the console then
// shows Google's name and picture from the sign-in. Edition checks a typed
// name and a new photo as it checks a guest's own (MESITA-6908).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { type CheckDeps, checkPhoto, checkText, type CheckVerdict, refusalResponse } from "../edition/check.ts";
import { loadEditionConfig } from "../edition/edition-config.ts";
import { sniffImageType } from "../places/photo-upload.ts";

export const BUSINESS_AVATAR_BUCKET = "business-avatars";
export const BUSINESS_NAME_MAX = 60;

export type BusinessProfile = { first_name: string | null; last_name: string | null; avatar_url: string | null };

const COLUMNS = "first_name, last_name, avatar_url";
const EMPTY: BusinessProfile = { first_name: null, last_name: null, avatar_url: null };

/** A person's Business face, EMPTY when none was set. A failed read answers `{ error }`. */
export async function readBusinessProfile(admin: SupabaseClient, userId: string): Promise<BusinessProfile | { error: string }> {
  const { data, error } = await admin.from("business_profiles").select(COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) return { error: error.message };
  return (data as BusinessProfile | null) ?? EMPTY;
}

/** Business faces by auth user, for a team list: only the rows that exist. A
 *  failed read is logged and answers an empty map (names fall back to emails). */
export async function businessNames(admin: SupabaseClient, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return out;
  const { data, error } = await admin.from("business_profiles").select(`user_id, ${COLUMNS}`).in("user_id", ids);
  if (error) {
    console.error("[business-profile] read:", error.message);
    return out;
  }
  for (const r of (data ?? []) as (BusinessProfile & { user_id: string })[]) {
    const name = [r.first_name, r.last_name].filter(Boolean).join(" ").trim();
    if (name) out.set(r.user_id, name);
  }
  return out;
}

export type BusinessProfileBody = { first_name?: unknown; last_name?: unknown; avatar_url?: unknown };

/** A typed name: trimmed, "" clears it, at most BUSINESS_NAME_MAX. `undefined` = not sent. */
export function cleanName(v: unknown): string | null | undefined | "invalid" {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") return "invalid";
  const t = v.trim().replace(/\s+/g, " ");
  if (t === "") return null;
  return t.length > BUSINESS_NAME_MAX ? "invalid" : t;
}

/** The object path of a photo this person uploaded to business-avatars, or
 *  null for any other URL. */
export function ownAvatarPath(supabaseUrl: string, userId: string, url: unknown): string | null {
  if (typeof url !== "string") return null;
  const prefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${BUSINESS_AVATAR_BUCKET}/`;
  if (!url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length);
  return new RegExp(`^${userId}/[0-9]+-[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path) ? path : null;
}

async function checkAvatar(admin: SupabaseClient, userId: string, path: string, deps: CheckDeps): Promise<CheckVerdict> {
  const got = await admin.storage.from(BUSINESS_AVATAR_BUCKET).download(path);
  if (got.error || !got.data) return { outcome: "unavailable", reason: "avatar_unreadable" };
  const bytes = new Uint8Array(await got.data.arrayBuffer());
  const mime = sniffImageType(bytes)?.mime ?? (got.data.type || "image/jpeg");
  return await checkPhoto(admin, { door: "guest-photo", userId, placeId: null }, { bytes, mime }, deps);
}

const SAVE_FAILED = "Couldn't save. Try again.";

/** The signed-in person's save: `first_name`, `last_name`, `avatar_url`, each optional. */
export async function updateBusinessProfile(
  ctx: UserRequest,
  body: BusinessProfileBody,
  deps: { edition?: CheckDeps } = {},
): Promise<Response> {
  const { env, admin, user } = ctx;
  const first = cleanName(body.first_name);
  const last = cleanName(body.last_name);
  if (first === "invalid" || last === "invalid") {
    return json({ ok: false, code: "bad_name", error: `A name is at most ${BUSINESS_NAME_MAX} characters.` }, 400);
  }
  const avatarPath = body.avatar_url === undefined || body.avatar_url === null ? null : ownAvatarPath(env.url, user.id, body.avatar_url);
  if (body.avatar_url !== undefined && body.avatar_url !== null && !avatarPath) {
    return json({ ok: false, code: "bad_avatar", error: "That photo isn't one you uploaded here." }, 400);
  }

  const typed = [first ?? null, last ?? null];
  if (avatarPath || typed.some(Boolean)) {
    const edition: CheckDeps = { ...deps.edition, config: deps.edition?.config ?? await loadEditionConfig(admin) };
    const nameRefused = refusalResponse("text", await checkText(admin, { door: "guest-text", userId: user.id, placeId: null }, typed, edition));
    if (nameRefused) return nameRefused;
    if (avatarPath && edition.config?.check_photos) {
      const verdict = await checkAvatar(admin, user.id, avatarPath, edition);
      const refused = refusalResponse("photo", verdict);
      if (refused) {
        if (verdict.outcome === "refused") await admin.storage.from(BUSINESS_AVATAR_BUCKET).remove([avatarPath]);
        return refused;
      }
    }
  }

  const row: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() };
  if (first !== undefined) row.first_name = first;
  if (last !== undefined) row.last_name = last;
  if (body.avatar_url !== undefined) row.avatar_url = body.avatar_url === null ? null : body.avatar_url;
  const { data, error } = await admin.from("business_profiles").upsert(row, { onConflict: "user_id" }).select(COLUMNS).single();
  if (error) return failWithRequestId("business-me-update", SAVE_FAILED, error.message, { user_id: user.id });
  return json({ ok: true, profile: data as BusinessProfile });
}
