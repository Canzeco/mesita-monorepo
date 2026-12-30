// The one image renderer the server runs (resvg), and how its binary is read.
// Used by places/card-color-pick.ts (the colours of a place's photo,
// MESITA-8097).

import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";

const FETCH_TIMEOUT_MS = 15_000;

// The renderer (resvg, Rust compiled to WebAssembly). Its binary is read from
// our own bucket; the public addresses are the second try. It never runs unless
// its hash is this one.
const RESVG_WASM_SHA256 = "22bf6e9f9a100d972da0411a69c5ba504367fc1fa87b3b64e3f35e53926d2d70";
const RESVG_WASM_PATH = "renderer/resvg-2.6.2.wasm";
/** The bucket Rewards opened, the only thing still read from it. Move this
 *  before the bucket goes: docs/operations/gone.md, What is left of Rewards. */
const RESVG_WASM_BUCKET = "reward-cards";
const RESVG_WASM_PUBLIC = [
  "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
  "https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
];

/** The renderer's binary, from the first address that answers the right bytes. */
export async function readRenderer(supabaseUrl: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const kept = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${RESVG_WASM_BUCKET}/${RESVG_WASM_PATH}`;
  for (const url of [kept, ...RESVG_WASM_PUBLIC]) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!res.ok) { await res.body?.cancel(); continue; }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      if (Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("") !== RESVG_WASM_SHA256) continue;
      return bytes;
    } catch (_) { /* the next address */ }
  }
  throw new Error("the renderer could not be loaded");
}

let ready: Promise<void> | null = null;
async function drawn<T>(svg: string, binary: () => Promise<Uint8Array>, read: (image: { pixels: Uint8Array }) => T): Promise<T> {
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
      return read(image);
    } finally {
      image.free();
    }
  } finally {
    drawing.free();
  }
}

/** SVG to its pixels, four bytes each (red, green, blue, opacity). */
export const renderPixels = (svg: string, binary: () => Promise<Uint8Array>): Promise<Uint8Array> => drawn(svg, binary, (image) => image.pixels);
