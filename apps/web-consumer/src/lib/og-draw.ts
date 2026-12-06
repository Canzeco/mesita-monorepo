// What the link-preview images share (MESITA-4334, MESITA-4341): Google
// fonts as TrueType for next/og, and the PNG → JPEG step that keeps a photo
// card under WhatsApp's ~300 KB.

import sharp from "sharp";

const DAY = 60 * 60 * 24;

// Google serves TTF to a client that names no browser, which is what Satori
// reads (never woff2). A font that downloaded is kept for the instance; a
// failed download is dropped so the next card retries (MESITA-6087).
const fonts = new Map<string, Promise<ArrayBuffer | null>>();
export function loadGoogleFont(query: string): Promise<ArrayBuffer | null> {
  let font = fonts.get(query);
  if (!font) {
    font = (async (): Promise<ArrayBuffer | null> => {
      try {
        const cssRes = await fetch(`https://fonts.googleapis.com/css2?${query}&display=swap`);
        if (!cssRes.ok) return null;
        const css = await cssRes.text();
        const src = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
        if (!src) return null;
        const fontRes = await fetch(src);
        if (!fontRes.ok) return null;
        return await fontRes.arrayBuffer();
      } catch {
        return null;
      }
    })();
    fonts.set(query, font);
    void font.then((buf) => {
      if (!buf && fonts.get(query) === font) fonts.delete(query);
    });
  }
  return font;
}

/** next/og's PNG as a cached JPEG response; null if the encode failed. */
export async function jpegResponse(png: Response): Promise<Response | null> {
  try {
    const jpeg = await sharp(Buffer.from(await png.arrayBuffer()))
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
    return new Response(new Uint8Array(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": `public, max-age=${DAY}, s-maxage=${DAY}, stale-while-revalidate=${7 * DAY}`,
      },
    });
  } catch (err) {
    // A render or encode failure falls back to the Mesita card; say why
    // (MESITA-4365: a gift card fell back for hours without a word).
    console.error("[og-draw] card failed:", err);
    return null;
  }
}
