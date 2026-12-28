// The colour a build gives a place's card (MESITA-8097; Pato, 2026-12-28: the
// create and the rebuild pick one "analizando la hero image … un paso extra").
// No AI: the photo is made tiny, its pixels are read and the nearest of the
// eight colours wins. Only while nobody owns the place: place_card_color_pick
// refuses a claimed one, so a rebuild never undoes an owner's pick.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { errorMessage } from "../core/errors.ts";
import { imageInfo } from "../rewards/card-picture.ts";
import { readRenderer, renderPixels } from "../rewards/renderer.ts";
import type { CardColor } from "./card-colors.ts";
import { resizedPhotoUrl } from "./photo-sizes.ts";
import { readPlaces } from "./place-read.ts";

/** The photo is read this many pixels wide and tall. */
const SIDE = 32;
const PHOTO_TIMEOUT_MS = 10_000;
/** The whole step gives up after this: a build never waits longer for a colour. */
const STEP_TIMEOUT_MS = 20_000;

/** A pixel this close to grey says no colour. */
const PIXEL_MIN = 16;
/** Under this much colour over the whole photo, the photo is grey. */
const PHOTO_MIN = 4;
/** Wood, skin and warm light tint nearly every restaurant photo, so peach
 *  counts half: it wins only where nothing else says more. */
const PEACH_WEIGHT = 0.5;

/** The colour a hue (0 to 360) reads as. */
function ofHue(hue: number): Exclude<CardColor, "grey"> {
  if (hue < 12 || hue >= 325) return "pink";
  if (hue < 40) return "peach";
  if (hue < 70) return "yellow";
  if (hue < 155) return "green";
  if (hue < 195) return "teal";
  if (hue < 250) return "blue";
  return "lilac";
}

/** The nearest of the eight to the photo's main colour: every pixel votes for
 *  its hue, a vivid one more than a dull one. `pixels` holds four bytes each. Pure. */
export function nearestCardColor(pixels: Uint8Array): CardColor {
  const votes = new Map<CardColor, number>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const high = Math.max(r, g, b);
    const vivid = high - Math.min(r, g, b);
    if (vivid < PIXEL_MIN) continue;
    const turn = high === r ? ((g - b) / vivid + 6) % 6 : high === g ? (b - r) / vivid + 2 : (r - g) / vivid + 4;
    const color = ofHue(turn * 60);
    votes.set(color, (votes.get(color) ?? 0) + vivid * (color === "peach" ? PEACH_WEIGHT : 1));
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= PHOTO_MIN * (pixels.length / 4) ? best[0] : "grey";
}

async function colorOfPhoto(supabaseUrl: string, photo: string): Promise<CardColor> {
  const url = resizedPhotoUrl(supabaseUrl, photo, { width: SIDE * 2, resize: "contain", quality: 80 });
  if (!url) throw new Error("the photo is not in Mesita's Storage");
  // Asked for as a JPEG or a PNG: the renderer reads no WebP.
  const res = await fetch(url, { headers: { Accept: "image/jpeg, image/png" }, signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`photo ${res.status}`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!imageInfo(bytes)) throw new Error(`photo is ${res.headers.get("content-type") ?? "unknown"}`);
  const type = bytes[0] === 0x89 ? "image/png" : "image/jpeg";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}"><image width="${SIDE}" height="${SIDE}" preserveAspectRatio="xMidYMid slice" href="data:${type};base64,${encodeBase64(bytes)}"/></svg>`;
  // The bucket already holds the binary once a Rewards card was drawn; this step keeps none.
  return nearestCardColor(await renderPixels(svg, () => readRenderer(supabaseUrl, () => Promise.resolve())));
}

async function pick(admin: SupabaseClient, supabaseUrl: string, placeId: string): Promise<string> {
  const { data, error } = await readPlaces(admin, "photos").eq("id", placeId).maybeSingle();
  if (error) throw new Error(`places: ${error.message}`);
  const photo = (data?.photos as string[] | null | undefined)?.[0];
  if (!photo) return "no photo";
  const color = await colorOfPhoto(supabaseUrl, photo);
  const saved = await admin.rpc("place_card_color_pick", { p_place_id: placeId, p_color: color });
  if (saved.error) throw new Error(`place_card_color_pick: ${saved.error.message}`);
  return saved.data === true ? color : "kept: the place is claimed";
}

/** Gives the place's card its colour, if nobody owns the place. Never throws:
 *  a place with no colour is drawn pink, and the next rebuild tries again. */
export async function pickCardColor(admin: SupabaseClient, supabaseUrl: string, placeId: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("took too long")), STEP_TIMEOUT_MS);
    });
    console.log(`[card-color] ${placeId}: ${await Promise.race([pick(admin, supabaseUrl, placeId), late])}`);
  } catch (e) {
    console.error(`[card-color] ${placeId}: not picked: ${errorMessage(e)}`);
  } finally {
    clearTimeout(timer);
  }
}
