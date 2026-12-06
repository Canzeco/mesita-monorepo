// Shared place-image persistence — upserts place_media_assets rows, then
// mirrors source URLs into the place-images bucket.
//
// CREATE Details awaits storeFirstPlaceImage (one Google photo, now) so a
// Created place has a thumb before Enrich Images. Render's Enrich commit
// (internal-enricher-place-write) mirrors the ranked gallery through
// mirrorPlacePhotos.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInBackground } from "../core/background.ts";
import { sniffImage } from "../social/instagram-photo.ts";
import { savePhotoSizes } from "./photo-sizes.ts";
import { writePlace } from "./place-doc.ts";
import type { SavedAnalysis, StoredPhoto } from "../enrich/photo-analysis.ts";
import {
  imageIdFromPath,
  sanitiseAssets,
  sanitiseUrls,
} from "./store-place-images-sanitize.ts";

const IMAGE_BUCKET = "place-images";
const MAX_FETCH_BYTES = 12_000_000;
const FETCH_TIMEOUT_MS = 15_000;

/**
 * CREATE Details: mirror ONE Google photo now so a Created (not-yet-Enriched)
 * place still has a thumb in the app. Awaits the upload. Enrich Images later
 * replaces this with the ranked gallery. A failed mirror leaves the place's
 * photos alone (a Google photo URL is short-lived, so it is never saved as the
 * thumb) and keeps the asset row 'failed' for a retry or Enrich (MESITA-6204).
 */
export async function storeFirstPlaceImage(
  admin: SupabaseClient,
  supabaseUrl: string,
  projectId: string,
  sourceUrl: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string; url: string }> {
  const assets = sanitiseAssets([{ source: "google", source_url: sourceUrl }]);
  const url = assets[0]?.source_url ?? "";
  if (!url) {
    return { ok: false, error: "invalid_source_url", url: sourceUrl };
  }

  const { error: upsertErr } = await admin
    .from("place_media_assets")
    .upsert(
      [{
        place_id: projectId,
        source: "google",
        source_url: url,
        state: "pending",
        likes_count: null,
        caption: null,
        analysis_text: null,
        source_metadata: { via: "create" },
        last_error: null,
      }],
      { onConflict: "place_id,source_url" },
    );
  if (upsertErr) {
    return { ok: false, error: `media_upsert: ${upsertErr.message}`, url };
  }

  const mirrored = await mirrorOne(admin, supabaseUrl, url);
  const { error: updateErr } = await admin
    .from("place_media_assets")
    .update({
      state: mirrored.ok ? "saved" : "failed",
      storage_path: mirrored.path,
      public_url: mirrored.publicUrl,
      mime_type: mirrored.contentType,
      bytes: mirrored.bytes,
      last_error: mirrored.error,
    })
    .eq("place_id", projectId)
    .eq("source_url", url);
  if (updateErr) {
    console.error("[store-first-place-image] asset_update:", updateErr.message);
  }

  if (!mirrored.ok) {
    return { ok: false, error: mirrored.error ?? "mirror_failed", url };
  }
  const placeRes = await writePlace(admin, {
    mode: "update",
    id: projectId,
    patch: { photos: [mirrored.url] },
  });
  if (!placeRes.ok) {
    return { ok: false, error: `place_update: ${placeRes.error}`, url };
  }
  return { ok: true, url: mirrored.url };
}

/** Copy source images into the bucket and return each durable URL with the
 *  source it came from. A URL that fails to copy is dropped. This does not
 *  write the place. */
export async function mirrorPlacePhotos(
  admin: SupabaseClient,
  supabaseUrl: string,
  urls: string[],
): Promise<StoredPhoto[]> {
  const clean = sanitiseUrls(urls).slice(0, 10);
  const settled = await Promise.all(clean.map(async (sourceUrl) => {
    const row = await mirrorOne(admin, supabaseUrl, sourceUrl);
    return { sourceUrl, row };
  }));
  const durable: StoredPhoto[] = [];
  const seen = new Set<string>();
  for (const item of settled) {
    const publicUrl = item.row.ok ? item.row.publicUrl : null;
    if (!publicUrl || seen.has(publicUrl)) continue;
    seen.add(publicUrl);
    durable.push({ sourceUrl: item.sourceUrl, publicUrl });
  }
  return durable;
}

/** The description stays on the photo the gallery shows. A failure here does
 *  not undo the profile write. */
export async function saveGalleryAnalyses(
  admin: SupabaseClient,
  placeId: string,
  rows: SavedAnalysis[],
): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await admin.from("place_media_assets").upsert(
    rows.map((row) => ({
      place_id: placeId,
      source: row.source,
      source_url: row.sourceUrl,
      public_url: row.publicUrl,
      state: "saved",
      analysis_text: row.text,
    })),
    { onConflict: "place_id,source_url" },
  );
  if (error) console.error(`[store-place-images] analysis: ${error.message}`);
}

async function mirrorOne(
  admin: SupabaseClient,
  supabaseUrl: string,
  sourceUrl: string,
): Promise<{
  ok: boolean;
  url: string;
  imageId: string | null;
  path: string | null;
  publicUrl: string | null;
  contentType: string | null;
  bytes: number | null;
  error: string | null;
}> {
  const publicPrefix = `${supabaseUrl}/storage/v1/object/public/${IMAGE_BUCKET}/`;
  if (sourceUrl.startsWith(publicPrefix)) {
    const existingPath = sourceUrl.slice(publicPrefix.length);
    return {
      ok: true,
      url: sourceUrl,
      imageId: imageIdFromPath(existingPath),
      path: existingPath,
      publicUrl: sourceUrl,
      contentType: null,
      bytes: null,
      error: null,
    };
  }

  const failed = (error: string, contentType: string | null = null, size: number | null = null) => ({
    ok: false as const,
    url: sourceUrl,
    imageId: null,
    path: null,
    publicUrl: null,
    contentType,
    bytes: size,
    error,
  });
  if (!sourceUrl.startsWith("https://")) return failed("not_https");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(sourceUrl, { signal: ctrl.signal });
    if (!res.ok) {
      await res.body?.cancel();
      return failed(`fetch_http_${res.status}`);
    }
    // Stream with a byte cap: a huge body is cut off, never held whole.
    const read = await readCapped(res, MAX_FETCH_BYTES);
    if (!read.ok) return failed("invalid_size", null, read.bytes);
    const bytes = read.data;
    if (bytes.byteLength === 0) return failed("invalid_size", null, 0);
    // The bytes decide the type, not the remote header: JPG, PNG or WEBP only.
    const image = sniffImage(bytes);
    if (!image) return failed("not_image", res.headers.get("content-type"), bytes.byteLength);
    const contentType = image.contentType;

    const imageId = await hashBytes(bytes);
    const path = `images/${imageId}.${image.ext}`;
    const { error: uploadErr } = await admin.storage
      .from(IMAGE_BUCKET)
      .upload(path, bytes, { contentType, upsert: true });
    if (uploadErr) {
      return {
        ok: false,
        url: sourceUrl,
        imageId: null,
        path: null,
        publicUrl: null,
        contentType,
        bytes: bytes.byteLength,
        error: `upload_${uploadErr.message}`,
      };
    }
    const publicUrl = `${publicPrefix}${path}`;
    // The three sizes screens load (MESITA-2966); the original is already safe.
    runInBackground(savePhotoSizes(admin, supabaseUrl, IMAGE_BUCKET, path));
    return {
      ok: true,
      url: publicUrl,
      imageId,
      path,
      publicUrl,
      contentType,
      bytes: bytes.byteLength,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      url: sourceUrl,
      imageId: null,
      path: null,
      publicUrl: null,
      contentType: null,
      bytes: null,
      error: err instanceof Error ? err.message : "fetch_failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function readCapped(
  res: Response,
  max: number,
): Promise<{ ok: true; data: Uint8Array } | { ok: false; bytes: number }> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel();
    return { ok: false, bytes: declared };
  }
  if (!res.body) return { ok: true, data: new Uint8Array() };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return { ok: false, bytes: total };
    }
    chunks.push(value);
  }
  const data = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    data.set(chunk, at);
    at += chunk.byteLength;
  }
  return { ok: true, data };
}

async function hashBytes(input: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", input as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
