// The Rewards card's picture, drawn by Mesita (MESITA-7704).
//
// One picture per place, layout and state: the place's photo, a dark fade,
// and N of M circles. It is the strip of an Apple Wallet pass and the hero of
// a Google Wallet pass, and the card page shows the same one.
//
// NO TEXT is drawn. The place's name, "3 of 5" and the reward line are fields
// the pass and the page write themselves, in the guest's language and the
// system's type; baked into a picture they would be read twice and never
// translated.
//
// Quality bar (Pato: "I want the image to look very good, no cheap junk"):
//   · drawn at the wallet's real pixel size: Apple's strip at 3x (1125×432),
//     Google's hero at its full 1032×336;
//   · a photo is never upscaled. Apple falls to 2x when the photo cannot
//     cover 3x; a photo too small for the smallest size is not used and the
//     card is the clean brand one (ink ground, a pink glow);
//   · the photo is cropped around its focus point (the centre, as the place
//     profile crops it, until a place stores one);
//   · the fade is strong enough for white circles on any photo: the band the
//     circles sit in is at least 62% black over the photo.
//
// This file only writes SVG and is pure; card-picture-render.ts turns it
// into a PNG.

export type CardLayout = "apple" | "google";

/** Each layout in points and the pixel scales it is drawn at, best first. */
export const LAYOUTS: Record<CardLayout, { width: number; height: number; scales: readonly number[] }> = {
  // Apple Wallet storeCard strip: 375×144 pt, @3x then @2x.
  apple: { width: 375, height: 144, scales: [3, 2] },
  // Google Wallet hero: 1032×336 px, drawn as 344×112 pt at 3.
  google: { width: 344, height: 112, scales: [3] },
};

export const INK = "#1a0708";
export const PINK = "#fb2b7b";

export type Photo = { dataUri: string; width: number; height: number };

/** The pixel size of a layout at a scale. Pure. */
export function pixelSize(layout: CardLayout, scale: number): { width: number; height: number } {
  const l = LAYOUTS[layout];
  return { width: l.width * scale, height: l.height * scale };
}

/**
 * The largest scale this photo covers without being upscaled, or null when
 * it covers none (the card is then the brand one, at the best scale). Pure.
 */
export function photoScale(layout: CardLayout, photo: { width: number; height: number } | null): number | null {
  if (!photo) return null;
  for (const s of LAYOUTS[layout].scales) {
    const px = pixelSize(layout, s);
    if (photo.width >= px.width && photo.height >= px.height) return s;
  }
  return null;
}

/** Where the circles sit, in points. One row, centred, sized to the count. Pure. */
export function circleRow(layout: CardLayout, total: number): { r: number; cy: number; xs: number[] } {
  const { width, height } = LAYOUTS[layout];
  // 5 circles are large, 10 still clear: the row never passes 78% of the width.
  const maxRow = width * 0.78;
  const gapRatio = 0.42; // the gap, as a share of a circle's diameter
  const dFit = maxRow / (total + (total - 1) * gapRatio);
  const d = Math.min(dFit, height * 0.235);
  const gap = d * gapRatio;
  const row = total * d + (total - 1) * gap;
  const x0 = (width - row) / 2 + d / 2;
  return {
    r: d / 2,
    cy: height - height * 0.16 - d / 2,
    xs: Array.from({ length: total }, (_, i) => x0 + i * (d + gap)),
  };
}

const n = (v: number) => String(Math.round(v * 1000) / 1000);

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
}

/** The photo, cover-cropped around its focus point so that no edge shows. Pure. */
export function photoPlacement(
  box: { width: number; height: number },
  photo: { width: number; height: number },
  focus: { x: number; y: number },
): { x: number; y: number; width: number; height: number } {
  const scale = Math.max(box.width / photo.width, box.height / photo.height);
  const width = photo.width * scale;
  const height = photo.height * scale;
  // Put the focus point at the box's centre, then pull back inside the edges.
  const x = Math.min(0, Math.max(box.width - width, box.width / 2 - clamp01(focus.x) * width));
  const y = Math.min(0, Math.max(box.height - height, box.height / 2 - clamp01(focus.y) * height));
  return { x, y, width, height };
}

export type CardPictureInput = {
  layout: CardLayout;
  /** Visits counted, 0..total. */
  filled: number;
  /** Visits that fill the card: 5, 8 or 10. */
  total: number;
  /** The place's photo, or null for the brand card. */
  photo: Photo | null;
  /** Where the photo's subject is, 0..1 each way. Default the centre. */
  focus?: { x: number; y: number };
  /** Pixels per point. Default: the best the photo covers, else the layout's best. */
  scale?: number;
};

/** The picture as SVG, sized in real pixels. Pure. */
export function cardPictureSvg(input: CardPictureInput): { svg: string; width: number; height: number; scale: number; usesPhoto: boolean } {
  const { layout, total } = input;
  if (!Number.isInteger(total) || total < 1 || total > 12) throw new Error(`card picture: total ${total}`);
  if (!Number.isInteger(input.filled) || input.filled < 0 || input.filled > total) throw new Error(`card picture: filled ${input.filled} of ${total}`);
  const covered = photoScale(layout, input.photo);
  const usesPhoto = input.photo !== null && covered !== null;
  const scale = input.scale ?? covered ?? LAYOUTS[layout].scales[0];
  const { width: W, height: H } = LAYOUTS[layout];
  const px = pixelSize(layout, scale);
  const row = circleRow(layout, total);
  const ring = Math.max(1.25, row.r * 0.11);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${px.width}" height="${px.height}" viewBox="0 0 ${W} ${H}">`,
    `<defs>`,
    // The fade: light at the top so the photo reads, 62% and more where the circles sit.
    `<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0" stop-color="#000" stop-opacity="0.16"/>`,
    `<stop offset="0.38" stop-color="#000" stop-opacity="0.26"/>`,
    `<stop offset="0.62" stop-color="#000" stop-opacity="0.62"/>`,
    `<stop offset="1" stop-color="#000" stop-opacity="0.8"/>`,
    `</linearGradient>`,
    `<radialGradient id="glow" cx="0.82" cy="0.05" r="0.95">`,
    `<stop offset="0" stop-color="${PINK}" stop-opacity="0.5"/>`,
    `<stop offset="0.55" stop-color="${PINK}" stop-opacity="0.12"/>`,
    `<stop offset="1" stop-color="${PINK}" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<clipPath id="box"><rect width="${W}" height="${H}"/></clipPath>`,
    `</defs>`,
    `<g clip-path="url(#box)">`,
    `<rect width="${W}" height="${H}" fill="${INK}"/>`,
  );
  if (usesPhoto && input.photo) {
    const p = photoPlacement({ width: W, height: H }, input.photo, input.focus ?? { x: 0.5, y: 0.5 });
    parts.push(
      `<image xlink:href="${input.photo.dataUri}" x="${n(p.x)}" y="${n(p.y)}" width="${n(p.width)}" height="${n(p.height)}" preserveAspectRatio="none" image-rendering="optimizeQuality"/>`,
      `<rect width="${W}" height="${H}" fill="url(#fade)"/>`,
    );
  } else {
    parts.push(`<rect width="${W}" height="${H}" fill="url(#glow)"/>`);
  }
  for (let i = 0; i < total; i++) {
    const cx = n(row.xs[i]);
    const cy = n(row.cy);
    if (i < input.filled) {
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${n(row.r)}" fill="#fff"/>`);
    } else {
      // An empty place: a clear white ring over a dark fill, so it reads as
      // "to come" on a bright photo and on a dark one, and never as filled.
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${n(row.r - ring / 2)}" fill="#000" fill-opacity="0.38" stroke="#fff" stroke-opacity="0.92" stroke-width="${n(ring)}"/>`,
      );
    }
  }
  parts.push(`</g>`, `</svg>`);
  return { svg: parts.join(""), width: px.width, height: px.height, scale, usesPhoto };
}

// ── Reading a photo's size from its first bytes ────────────────────────────

/** The pixel size and type of a JPEG, PNG or WebP, from its header; null for
 *  anything else. Enough to refuse an upscale before any decoding. Pure. */
export function imageInfo(b: Uint8Array): { width: number; height: number; mime: "image/jpeg" | "image/png" | "image/webp" } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
    return { width: v.getUint32(16), height: v.getUint32(20), mime: "image/png" };
  }
  if (b.length >= 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === "VP8X") return { width: 1 + (b[24] | b[25] << 8 | b[26] << 16), height: 1 + (b[27] | b[28] << 8 | b[29] << 16), mime: "image/webp" };
    if (kind === "VP8 ") return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff, mime: "image/webp" };
    if (kind === "VP8L") {
      const bits = v.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, mime: "image/webp" };
    }
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      // Start-of-frame markers carry the size; C4, C8 and CC are not frames.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: v.getUint16(i + 7), height: v.getUint16(i + 5), mime: "image/jpeg" };
      }
      i += 2 + v.getUint16(i + 2);
    }
  }
  return null;
}
