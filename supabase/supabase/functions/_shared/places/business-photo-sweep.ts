// The sweep of a place's dropped Profile uploads (MESITA-6030).
//
// business-place-photo-upload stores a photo at once, but only the page's
// Save puts it in the gallery, so a photo removed before Save or dropped by
// Discard stays in place-images under business/<place>/ with nothing pointing
// at it. Each upload sweeps the place's folder: an original that neither the
// gallery (`photos`) nor the profile picture pick (`profile_photo`) names, and
// that is older than a day, goes, with its saved sizes (photo-sizes.ts).
//
// The day is the safety: a photo just uploaded in another tab, not saved yet,
// is never swept from under it. A name that is not an upload's
// `<epoch ms>-<id>.<ext>` (photoObjectPath) is never touched.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { readPlaces } from "./place-read.ts";
import { businessPhotoPrefix } from "./place-media-update.ts";

const BUCKET = "place-images";
/** An unsaved upload is kept this long before a sweep may take it. */
export const SWEEP_MIN_AGE_MS = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 1000;

const ORIGINAL = /^(\d{10,})-[A-Za-z0-9-]+\.(jpg|png|webp)$/;
const SIZE = /^(.+)@\d+\.webp$/;

/**
 * Which file names in business/<place>/ to delete. `names` are the folder's
 * entries; `referenced` the file names (folder-relative) the place still
 * shows. An original goes when unreferenced and old enough; a size goes with
 * its original, or when its original is already gone and unreferenced. Pure.
 */
export function sweepableNames(
  names: readonly string[],
  referenced: ReadonlySet<string>,
  now: number,
  minAgeMs = SWEEP_MIN_AGE_MS,
): string[] {
  const dropOriginal = (name: string): boolean => {
    if (referenced.has(name)) return false;
    const m = ORIGINAL.exec(name);
    if (!m) return false;
    const at = Number(m[1]);
    return Number.isFinite(at) && now - at >= minAgeMs;
  };
  const out: string[] = [];
  for (const name of names) {
    const size = SIZE.exec(name);
    if (size) {
      // A size follows its original's fate, whether or not the original is
      // still listed: the gallery names originals, never sizes.
      if (dropOriginal(size[1])) out.push(name);
      continue;
    }
    if (dropOriginal(name)) out.push(name);
  }
  return out;
}

/** The folder-relative file names a place's stored URLs point at. Pure. */
export function referencedNames(urls: readonly unknown[], prefix: string): Set<string> {
  const out = new Set<string>();
  for (const u of urls) {
    if (typeof u !== "string") continue;
    const url = u.trim();
    if (!url.startsWith(prefix)) continue;
    const name = url.slice(prefix.length).split(/[?#]/)[0];
    out.add(name);
    // A stored size URL keeps its original too.
    const size = SIZE.exec(name);
    if (size) out.add(size[1]);
  }
  return out;
}

/** Sweep one place's folder. Never throws; a failed read sweeps nothing. */
export async function sweepBusinessPhotos(
  admin: SupabaseClient,
  supabaseUrl: string,
  placeId: string,
  now = Date.now(),
): Promise<{ removed: number; error?: string }> {
  try {
    const { data: row, error: rowErr } = await readPlaces(admin, "photos, profile_photo", { raw: true })
      .eq("id", placeId)
      .maybeSingle();
    if (rowErr || !row) return { removed: 0, error: rowErr?.message ?? "place not found" };
    const photos = Array.isArray(row.photos) ? (row.photos as unknown[]) : [];
    const referenced = referencedNames([...photos, row.profile_photo], businessPhotoPrefix(supabaseUrl, placeId));

    const folder = `business/${placeId}`;
    const { data: listed, error: listErr } = await admin.storage.from(BUCKET).list(folder, { limit: LIST_LIMIT });
    if (listErr) return { removed: 0, error: listErr.message };
    const names = (listed ?? []).map((o: { name?: unknown }) => o.name).filter((n): n is string => typeof n === "string");
    const drop = sweepableNames(names, referenced, now);
    if (drop.length === 0) return { removed: 0 };
    const { error: rmErr } = await admin.storage.from(BUCKET).remove(drop.map((n) => `${folder}/${n}`));
    if (rmErr) return { removed: 0, error: rmErr.message };
    return { removed: drop.length };
  } catch (e) {
    return { removed: 0, error: errorMessage(e) };
  }
}
