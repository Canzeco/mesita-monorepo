// Drawing one Rewards card picture and keeping it (MESITA-7704). Only
// internal-reward-card-draw imports this file: it carries the renderer.
//
// The photo comes through our own Storage's resizer, at the picture's width:
// it answers a JPEG or a PNG, which the renderer can read, and
// it never enlarges, so a photo smaller than the picture comes back small and
// the card is then the brand one. A photo that cannot be read right now stores
// nothing, so a passing fault never becomes a place's picture for good.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { resizedPhotoUrl } from "../places/photo-sizes.ts";
import { isUuid } from "../places/place-id.ts";
import { type CardLayout, cardPictureSvg, imageInfo, LAYOUTS, type Photo, photoScale, pixelSize } from "./card-picture.ts";
import { brandPicturePath, CARD_PICTURE_BUCKET, type CardPictureAsk, cardPicturePath, cardPictureUrl } from "./card-picture-store.ts";
import { VISITS_TO_FILL } from "./rewards.ts";

const FETCH_TIMEOUT_MS = 15_000;
const PHOTO_QUALITY = 88;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

// The renderer (resvg, Rust compiled to WebAssembly). Its binary is read from
// our own bucket; the public addresses are the second try, and the first draw
// ever puts it in the bucket. It never runs unless its hash is this one.
const RESVG_WASM_SHA256 = "22bf6e9f9a100d972da0411a69c5ba504367fc1fa87b3b64e3f35e53926d2d70";
const RESVG_WASM_PATH = "renderer/resvg-2.6.2.wasm";
const RESVG_WASM_PUBLIC = [
  "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
  "https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
];

export type Store = (path: string, bytes: Uint8Array, contentType: string) => Promise<void>;

/** The renderer's binary, from the first address that answers the right bytes. */
export async function readRenderer(supabaseUrl: string, store: Store, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  for (const url of [cardPictureUrl(supabaseUrl, RESVG_WASM_PATH), ...RESVG_WASM_PUBLIC]) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!res.ok) { await res.body?.cancel(); continue; }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      if (Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("") !== RESVG_WASM_SHA256) continue;
      if (RESVG_WASM_PUBLIC.includes(url)) {
        await store(RESVG_WASM_PATH, bytes, "application/wasm").catch((e) => console.warn("[reward-card-draw] renderer not kept:", e instanceof Error ? e.message : e));
      }
      return bytes;
    } catch (_) { /* the next address */ }
  }
  throw new Error("the renderer could not be loaded");
}

let ready: Promise<void> | null = null;
/** SVG to PNG bytes. */
export async function renderPng(svg: string, binary: () => Promise<Uint8Array>): Promise<Uint8Array> {
  ready ??= binary().then((b) => initWasm(b)).catch((e) => {
    ready = null; // a later draw tries again
    throw e;
  });
  await ready;
  // Both hold WebAssembly memory that nothing else gives back.
  const drawing = new Resvg(svg, { fitTo: { mode: "original" } });
  try {
    const image = drawing.render();
    try {
      return image.asPng();
    } finally {
      image.free();
    }
  } finally {
    drawing.free();
  }
}

/** The place's photo at the layout's size, or null when it is truly too small
 *  for the smallest one. Throws when it cannot be read as a JPEG or PNG. */
export async function readPhoto(supabaseUrl: string, photoUrl: string, layout: CardLayout, fetchImpl: typeof fetch = fetch): Promise<Photo | null> {
  const best = LAYOUTS[layout].scales[0];
  const size = pixelSize(layout, best);
  let kept: Photo | null = null;
  // The whole photo at the picture's width, so the crop is ours to place. One
  // even wider than the picture comes back too low, and is asked for cut.
  for (const r of [{ width: size.width, resize: "contain" }, { ...size, resize: "cover" }] as const) {
    const url = resizedPhotoUrl(supabaseUrl, photoUrl, { ...r, quality: PHOTO_QUALITY });
    if (!url) throw new Error("the photo is not in Mesita's Storage");
    const res = await fetchImpl(url, { headers: { Accept: "image/jpeg, image/png" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) { await res.body?.cancel(); throw new Error(`photo ${res.status}`); }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const info = bytes.length <= PHOTO_MAX_BYTES ? imageInfo(bytes) : null;
    if (!info) throw new Error(`photo is ${res.headers.get("content-type") ?? "unknown"}, ${bytes.length} bytes`);
    const scale = photoScale(layout, info);
    if (scale !== null && scale > (photoScale(layout, kept) ?? 0)) kept = { dataUri: `data:${info.mime};base64,${encodeBase64(bytes)}`, width: info.width, height: info.height };
    // Drawn at its best already, or too narrow for a cut to help.
    if (scale === best || info.width < size.width) break;
  }
  return kept;
}

/** The ask in a request's body, or null. Pure. */
export function readAsk(b: Record<string, unknown>): CardPictureAsk | null {
  const { place_id, photo_url, layout, filled, total } = b;
  if (!isUuid(place_id) || (photo_url !== null && typeof photo_url !== "string")) return null;
  if (layout !== "apple" && layout !== "google") return null;
  if (!(VISITS_TO_FILL as readonly unknown[]).includes(total) || !Number.isInteger(filled) || (filled as number) < 0 || (filled as number) > (total as number)) return null;
  return { place_id, photo_url: photo_url || null, layout, filled: filled as number, total: total as number };
}

export type DrawDeps = {
  photo: (photoUrl: string, layout: CardLayout) => Promise<Photo | null>;
  render: (svg: string) => Promise<Uint8Array>;
  store: Store;
  /** Writes down how it went: where the picture is, or why there is none. */
  done: (path: string, storedPath: string | null, error: string | null) => Promise<void>;
};

/** Draws the ask, keeps it, and answers where. Throws after writing the failure down. */
export async function drawCardPicture(deps: DrawDeps, ask: CardPictureAsk): Promise<string> {
  const path = await cardPicturePath(ask);
  try {
    const photo = ask.photo_url ? await deps.photo(ask.photo_url, ask.layout) : null;
    const stored = photo ? path : brandPicturePath(ask);
    const { svg } = cardPictureSvg({ layout: ask.layout, filled: ask.filled, total: ask.total, photo });
    await deps.store(stored, await deps.render(svg), "image/png");
    await deps.done(path, stored, null);
    return stored;
  } catch (e) {
    await deps.done(path, null, (e instanceof Error ? e.message : String(e)).slice(0, 300)).catch(() => {});
    throw e;
  }
}

export function drawDeps(supabaseUrl: string, admin: SupabaseClient): DrawDeps {
  const store: Store = async (path, bytes, contentType) => {
    const { error } = await admin.storage.from(CARD_PICTURE_BUCKET).upload(path, bytes, { contentType, cacheControl: "31536000", upsert: true });
    if (error) throw new Error(`upload: ${error.message}`);
  };
  return {
    photo: (url, layout) => readPhoto(supabaseUrl, url, layout),
    render: (svg) => renderPng(svg, () => readRenderer(supabaseUrl, store)),
    store,
    done: async (path, storedPath, failure) => {
      const { error } = await admin.rpc("reward_card_picture_done", { p_path: path, p_stored_path: storedPath, p_error: failure });
      if (error) throw new Error(`reward_card_picture_done: ${error.message}`);
    },
  };
}
