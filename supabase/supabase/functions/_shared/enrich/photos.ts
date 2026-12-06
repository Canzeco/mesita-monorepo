// The gallery Render may send. Only https links (photo analyses keep only
// https), ten at most. The write copies the bytes into place-images and stores
// durable URLs on `photos`, the one gallery (MESITA-2794): Enrich overwrites it.

const CAP = 10;

export function galleryFromPatch(patch: Record<string, unknown>): string[] {
  return galleryUrls(patch.photos);
}

/** Drop every gallery key so the commit writes `photos` only on purpose. */
export function patchWithoutGallery(
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const { photos: _photos, mesita_photos: _mesita, google_photos: _google, ...rest } = patch;
  return rest;
}

export function galleryUrls(photos: unknown): string[] {
  if (!Array.isArray(photos)) return [];
  const out: string[] = [];
  for (const item of photos) {
    if (typeof item !== "string") continue;
    const url = item.trim();
    if (!url.startsWith("https://")) continue;
    if (out.includes(url)) continue;
    out.push(url);
    if (out.length === CAP) break;
  }
  return out;
}
