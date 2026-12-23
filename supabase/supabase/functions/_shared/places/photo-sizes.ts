// Every photo we store is saved in three sizes next to its original
// (MESITA-2966): `<path>@160.webp`, `@640.webp`, `@1280.webp`. Screens load
// the size they draw instead of the full file. The stored URL stays the
// original; clients derive a size with `photoUrl` (packages/place-profile).
//
// The sizes come from Supabase Storage image transformations, fetched once
// here and uploaded, so a screen never pays for a resize. A failure keeps the
// original only: clients fall back to it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const PHOTO_WIDTHS = [160, 640, 1280] as const;
type PhotoWidth = (typeof PHOTO_WIDTHS)[number];

const QUALITY = 75;
const FETCH_TIMEOUT_MS = 20_000;

/** `images/abc.jpg` → `images/abc.jpg@640.webp`. Mirrors photoUrl. */
export function sizePath(path: string, width: PhotoWidth): string {
  return `${path}@${width}.webp`;
}

/** Is this object one of the saved sizes, not an original? */
export function isSizePath(path: string): boolean {
  return /@\d+\.webp$/.test(path);
}

type Resize = { width: number; height?: number; resize: "contain" | "cover"; quality: number };

/** The resizer's address for a public object. It never enlarges. */
function renderUrl(supabaseUrl: string, bucket: string, path: string, r: Resize): string {
  const base = supabaseUrl.replace(/\/+$/, "");
  const height = r.height ? `&height=${r.height}` : "";
  return `${base}/storage/v1/render/image/public/${bucket}/${path}?width=${r.width}${height}&resize=${r.resize}&quality=${r.quality}`;
}

/** The same for a photo we know by its stored URL; null when it is not in our
 *  own Storage, which is the only host the server fetches a photo from. */
export function resizedPhotoUrl(supabaseUrl: string, photoUrl: string, r: Resize): string | null {
  const prefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/`;
  const m = photoUrl.startsWith(prefix) ? /^([a-z0-9-]+)\/([^?#]+)$/.exec(photoUrl.slice(prefix.length)) : null;
  return m && !m[2].split("/").includes("..") ? renderUrl(supabaseUrl, m[1], m[2], r) : null;
}

type PhotoSizesResult = { saved: number; errors: string[] };

// Storage refuses bursts (render 429, "too many connections" on upload), and
// an Enrich gallery is ten photos at once: sizes run two photos at a time,
// one width after another, each retried once.
const PARALLEL_PHOTOS = 2;
const RETRY_DELAY_MS = 1_500;
let running = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(task: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL_PHOTOS) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    return await task();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

async function saveOneSize(
  admin: SupabaseClient,
  supabaseUrl: string,
  bucket: string,
  path: string,
  width: PhotoWidth,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(renderUrl(supabaseUrl, bucket, path, { width, resize: "contain", quality: QUALITY }), {
      headers: { Accept: "image/webp" },
      signal: ctrl.signal,
    });
    if (!res.ok) return `${width}: render_http_${res.status}`;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (type !== "image/webp") return `${width}: render_type_${type || "none"}`;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0) return `${width}: render_empty`;
    const { error } = await admin.storage.from(bucket).upload(
      sizePath(path, width),
      bytes,
      { contentType: "image/webp", upsert: true, cacheControl: "31536000" },
    );
    return error ? `${width}: upload_${error.message}` : null;
  } catch (err) {
    return `${width}: ${err instanceof Error ? err.message : "failed"}`;
  } finally {
    clearTimeout(timer);
  }
}

/** Render and upload the three sizes of one stored original. Never throws. */
export function savePhotoSizes(
  admin: SupabaseClient,
  supabaseUrl: string,
  bucket: string,
  path: string,
  fetchImpl: typeof fetch = fetch,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<PhotoSizesResult> {
  if (isSizePath(path)) return Promise.resolve({ saved: 0, errors: [] });
  return inTurn(async () => {
    const errors: string[] = [];
    for (const width of PHOTO_WIDTHS) {
      let error = await saveOneSize(admin, supabaseUrl, bucket, path, width, fetchImpl);
      if (error) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
        error = await saveOneSize(admin, supabaseUrl, bucket, path, width, fetchImpl);
      }
      if (error) errors.push(error);
    }
    if (errors.length > 0) {
      console.warn("photo-sizes", bucket, path, errors.join("; "));
    }
    return { saved: PHOTO_WIDTHS.length - errors.length, errors };
  });
}
