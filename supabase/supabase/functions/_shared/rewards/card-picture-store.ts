// The Rewards card's picture: made once, kept in Storage (MESITA-7704).
//
// WHERE. The public bucket `reward-cards`. One object per place, photo,
// layout and state:
//
//   <place id>/<version>/<layout>-<filled>-of-<total>.png
//
//   version  the first 12 hex of SHA-256(photo URL, or "brand" with none)
//            + "-" + RENDERER. A new photo is a new version, so every state
//            is drawn again from it; a change to how the card is drawn bumps
//            RENDERER and does the same.
//   layout   apple (the pass's strip) or google (the pass's hero).
//   filled, total   the state. A changed number of visits is a new name.
//
// WHEN. Lazily: the first read that needs a picture draws it (about a
// second), every later one gets the stored file. Nothing is drawn ahead and
// nothing has to be invalidated: a name is never rewritten with other
// content, so it is cached for a year. Old versions stay behind, a few
// hundred KB each; a database reset purges the bucket and the pictures come
// back on the next read.
//
// A picture that cannot be made is null, never an error: the card page and
// the pass draw their own ground and the guest still has a card.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { type CardLayout, cardPictureSvg, imageInfo, type Photo } from "./card-picture.ts";

export const CARD_PICTURE_BUCKET = "reward-cards";
/** Bump when the drawing changes: every card is then drawn again. */
export const RENDERER = "r1";

const PHOTO_TIMEOUT_MS = 10_000;
const PHOTO_MAX_BYTES = 12 * 1024 * 1024;

// The renderer (resvg, Rust compiled to WebAssembly). Its binary is fetched
// once per cold start and checked against this hash before it runs.
const RESVG_WASM_SHA256 = "22bf6e9f9a100d972da0411a69c5ba504367fc1fa87b3b64e3f35e53926d2d70";
const RESVG_WASM_URLS = [
  "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
  "https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
];

async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

let renderer: Promise<void> | null = null;
function loadRenderer(): Promise<void> {
  renderer ??= (async () => {
    for (const url of RESVG_WASM_URLS) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
        if (!res.ok) continue;
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (await sha256Hex(bytes) !== RESVG_WASM_SHA256) continue;
        await initWasm(bytes);
        return;
      } catch (_) { /* the next mirror */ }
    }
    throw new Error("card picture: the renderer could not be loaded");
  })().catch((e) => {
    renderer = null; // a later request tries again
    throw e;
  });
  return renderer;
}

/** SVG → PNG bytes. */
export async function renderPng(svg: string): Promise<Uint8Array> {
  await loadRenderer();
  const image = new Resvg(svg, { fitTo: { mode: "original" } }).render();
  try {
    return image.asPng();
  } finally {
    image.free();
  }
}

/** The object's name in the bucket. Pure but for the hash. */
export async function cardPicturePath(
  placeId: string,
  photoUrl: string | null,
  layout: CardLayout,
  filled: number,
  total: number,
): Promise<string> {
  const version = `${(await sha256Hex(photoUrl ?? "brand")).slice(0, 12)}-${RENDERER}`;
  return `${placeId}/${version}/${layout}-${filled}-of-${total}.png`;
}

function publicUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${CARD_PICTURE_BUCKET}/${path}`;
}

/** The place's photo, ready to draw; null when it is not one we can draw
 *  (too heavy, not a JPEG, PNG or WebP). Throws when it cannot be fetched. */
async function readPhoto(url: string): Promise<Photo | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`photo ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > PHOTO_MAX_BYTES) return null;
  const info = imageInfo(bytes);
  if (!info) return null;
  return { dataUri: `data:${info.mime};base64,${encodeBase64(bytes)}`, width: info.width, height: info.height };
}

export type CardPictureAsk = {
  placeId: string;
  /** The place's profile photo, or null. */
  photoUrl: string | null;
  layout: CardLayout;
  filled: number;
  total: number;
};

/**
 * The picture's public URL, drawing and storing it first when it is not
 * there yet. Null when it could not be made; never throws.
 */
export async function ensureCardPicture(
  admin: SupabaseClient,
  supabaseUrl: string,
  ask: CardPictureAsk,
): Promise<string | null> {
  try {
    const total = ask.total;
    const filled = Math.min(Math.max(0, ask.filled), total);
    const path = await cardPicturePath(ask.placeId, ask.photoUrl, ask.layout, filled, total);
    const url = publicUrl(supabaseUrl, path);
    const there = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
    if (there.ok) return url;

    // A photo that cannot be fetched right now makes no picture at all: the
    // brand card stored under this photo's name would stay for good.
    const photo = ask.photoUrl ? await readPhoto(ask.photoUrl) : null;
    const { svg } = cardPictureSvg({ layout: ask.layout, filled, total, photo });
    const png = await renderPng(svg);
    const { error } = await admin.storage.from(CARD_PICTURE_BUCKET).upload(path, png, {
      contentType: "image/png",
      cacheControl: "31536000",
      upsert: true,
    });
    if (error) throw new Error(error.message);
    return url;
  } catch (e) {
    console.error("[reward-card-picture]", JSON.stringify({ place_id: ask.placeId, layout: ask.layout, error: e instanceof Error ? e.message : String(e) }));
    return null;
  }
}
