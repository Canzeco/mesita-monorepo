// Step 6, the gallery the Enrichment page describes.
// ANALYSIS_PROMPT / SORTING_PROMPT: twin of supabase _shared/enrich/enrichment-config.ts
// DEFAULT_IMAGE_*_PROMPT, pinned by twins.test.ts.
// Google photos are already best-first: take that many. Instagram posts come
// back newest first: rank that window by likes, then vision the top of each.
// Vision describes, the text model ranks, and keep is how many land on the
// profile. Vision off keeps that order and does not call the model. A failed
// describe keeps the order too. A photo the description judges black is removed
// before the rank (MESITA-5479).

import { INSTAGRAM_RESERVED } from "./channels.ts";
import { deadline } from "./timeout.ts";
import { APIFY_USD, charge, openaiUsd } from "./cost.ts";
import { openaiParams } from "./openai-params.ts";
import { errorMessage, oneLine } from "./run-log.ts";

const GALLERY_CAP = 10;
const GOOGLE_CAP = 10;
const INSTAGRAM_CAP = 30;

const ANALYSIS_PROMPT =
  "You are screening one photo for the gallery of a restaurant, bar, café or club in an app where people decide where to go out. One test decides everything: does this photo show what being there is like?\n\nAnswer in exactly this format, nothing else:\n\nVERDICT: white | gray | black\nKIND: room | outdoor | bar | detail | sign | crowd | friends | selfie | dancing-music | dish | spread | drink | facade | staff | other\nWHY: for gray or black, the rule that applies, in a few words; for white, \"-\"\nQUALITY: 1 to 5 (sharpness, light, framing, how much it makes you want to go)\nLIGHT: day | night | dark\nSHAPE: square | wide | tall\nNAMED: yes | no (the place's own name is readable on a real sign, neon or facade in the photo)\nSHOWS: one sentence, at most 25 words, on what is in the photo.\n\nWHITE, it clearly shows being there:\n- The room with its ambience, full or empty, when it is lit and styled.\n- A terrace, rooftop, garden or view.\n- The bar.\n- The detail that makes the place unique: a mural, a ceiling, lamps.\n- A real sign or neon with the place's name, photographed in the place.\n- The facade or entrance when the place's name is readable on it and the photo is well lit and framed.\n- A full room or a busy bar.\n- Friends laughing, talking or toasting.\n- A group celebrating.\n- A selfie or group selfie with the place visible behind.\n- People dancing, or live music seen as part of the room.\n- A dish, a table of shared dishes, or a drink that looks appetizing.\n\nGRAY, a real photo of the place that depends on context:\n- Dark and moody, but the room can still be read.\n- The facade or entrance with no readable name, or poorly shot.\n- A chef, bartender or waiter at work in the place.\n- A good photo with a small logo or watermark in a corner.\n- Black and white or filtered, with the place still readable.\n- Children as part of a family table, not close up.\n- Seasonal decor that will go out of date.\n- A staff team photo.\n- A plain, ordinary photo of food or of the room: real, but not appealing.\n\nBLACK, never shown:\n- A flyer, poster or announcement of an event, a DJ, an artist or a guest.\n- A promo, a price or an offer.\n- Any text, date or hashtag drawn over a photo, even when the photo underneath is good.\n- A menu or a price board.\n- A logo or brand card that is a graphic, not a photo.\n- A screenshot, a meme, a repost or a collage.\n- A posed promo portrait of one person.\n- A face close-up or selfie where the place cannot be seen.\n- A dead room: chairs on tables, closed, under construction.\n- Back of house, a bathroom, a parking lot, or a street without the place.\n- Packaging or delivery bags, or a product on a plain background.\n- Blurry, crooked, or so dark you cannot tell what it is.\n- Anything that is not this kind of place, its food, its drinks or its guests.\n\nRules for the hard cases:\n- People are white when they are guests enjoying themselves in the place, and black when the photo is an ad or a portrait.\n- Text that exists in the real world (a neon, a sign, a printed cup) is fine. Text added on top of the image is black.\n- When unsure between white and gray, say gray. When unsure between gray and black, say gray, unless there is added text: added text is always black.";

const SORTING_PROMPT =
  "You are ordering the photo gallery of one restaurant, bar, café or club for an app where people decide where to go out. The guest's question is \"do I want to be there tonight?\". You cannot see the photos. Each one was screened and comes as a tagged description: VERDICT (white, gray or black), KIND, WHY, QUALITY (1 to 5), LIGHT, SHAPE, NAMED and SHOWS.\n\nFirst, read all the descriptions and work out what kind of place this is: a club or nightlife bar, a restaurant, a café or brunch spot, or a food-first spot (a taquería, a bakery, a stand). The kind of place changes what leads.\n\nThen order every photo, best first:\n\n1. Tiers. Every white comes before every gray, and every gray before every black. Inside a tier, higher QUALITY comes first. A description with no tags, or \"(no description)\", goes with the grays, at their end. Rule 2 overrides the tiers for the first photo only.\n\n2. The first photo says this place, not any place: a guest should recognise it on arrival. Lead with the best NAMED yes photo of KIND sign, facade, room, outdoor or bar with QUALITY 4 or 5, even when it is gray. Otherwise lead with KIND room, outdoor, bar or crowd, highest QUALITY: for a club or nightlife bar prefer a full room at night, for a café or brunch spot the room in daylight. A dish, spread or drink leads only when no photo shows the place, even at a food-first spot: a plate of tacos looks the same everywhere. A selfie or a detail never leads.\n\n3. The next five tell the whole story: the place, the people enjoying it, and the food or drink. Use what the set has, and never put more than two of the same KIND in a row. Photos of people having a good time together (crowd, friends, selfie, dancing-music) are as valuable as the room and the food. Do not push them down. At a food-first spot, the best dish comes second.\n\n4. Repeats. When two photos show the same dish, the same angle or the same moment, keep the better one in place and send the other to the end of its tier.\n\n5. Food. After the three best dish, spread or drink photos, further ones go to the end of the whites, unless this is a food-first spot.\n\n6. Grays depend on the place:\n- Dark and moody is good for a club or bar, weak for a café.\n- A daylight room is good for a café or brunch spot, weak for a club.\n- At most one facade, one staff photo and one seasonal photo before the end of the grays.\n- Children in a family scene are fine for a family place, and last among the grays anywhere else.\n\n7. Ties. Between two photos that are otherwise equal for the first position, prefer SHAPE square, because the app shows the first photo in a square tile. This never outweighs any rule above.\n\n8. Blacks go last, in any order.";

type FetchImpl = typeof fetch;

type ChatBody = {
  choices?: { message?: { content?: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

/** The image knobs a run uses, every one filled. */
export type ImageKnobs = {
  gatherGoogleImages: number;
  analyzeGoogleImages: number;
  analyzeInstagramImages: number;
  saveTotalImages: number;
  visionEnabled: boolean;
  imageAnalysisPrompt: string;
  imageSortingPrompt: string;
  visionModel: string;
  sortModel: string;
};

type InstagramPost = { displayUrl?: unknown; likesCount?: unknown };

/** The code defaults, what the Enrichment page ships with. */
export function defaultImageKnobs(): ImageKnobs {
  return {
    gatherGoogleImages: 10,
    analyzeGoogleImages: 10,
    analyzeInstagramImages: 10,
    saveTotalImages: 10,
    visionEnabled: true,
    imageAnalysisPrompt: ANALYSIS_PROMPT,
    imageSortingPrompt: SORTING_PROMPT,
    visionModel: "gpt-6-luna",
    sortModel: "gpt-6-luna",
  };
}

// The description prompt answers "VERDICT: white | gray | black" first.
function isBlack(description: string | undefined): boolean {
  return /^\s*VERDICT:\s*black\b/im.test(description ?? "");
}

/** `urls` in the ranker's order, at most `keep`. Indices it skipped follow in
 *  their own order; an unreadable order keeps the input order. */
export function applyPhotoOrder(urls: string[], raw: unknown, keep = GALLERY_CAP): string[] {
  const cap = clamp(keep, GALLERY_CAP);
  const order = normaliseOrder(raw, urls.length);
  if (!order) return urls.slice(0, cap);
  return order.map((index) => urls[index]).filter((url): url is string => !!url).slice(0, cap);
}

function normaliseOrder(raw: unknown, length: number): number[] | null {
  if (!Array.isArray(raw)) return null;
  const order: number[] = [];
  const seen = new Set<number>();
  for (const value of raw) {
    const n = typeof value === "number" ? value : Number(value);
    if (Number.isInteger(n) && n >= 0 && n < length && !seen.has(n)) {
      order.push(n);
      seen.add(n);
    }
  }
  for (let i = 0; i < length; i++) {
    if (!seen.has(i)) order.push(i);
  }
  return order;
}

/** The posts' https image links, most liked first. Apify returns the newest
 *  posts; likes decide which of that window is seen first. */
export function rankPostsByLikes(posts: InstagramPost[]): string[] {
  return posts
    .filter((post): post is InstagramPost & { displayUrl: string } =>
      typeof post.displayUrl === "string" && post.displayUrl.startsWith("https://")
    )
    .sort((a, b) => (likesOf(b.likesCount) - likesOf(a.likesCount)))
    .map((post) => post.displayUrl);
}

function likesOf(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function instagramHandle(url: string | null | undefined): string | null {
  const match = /instagram\.com\/([^/?#]+)/i.exec(url ?? "");
  if (!match) return null;
  const handle = match[1].replace(/^@/, "").trim();
  if (!handle) return null;
  if (INSTAGRAM_RESERVED.includes(handle.toLowerCase())) return null;
  return handle;
}

/** The account's newest posts (at most `depth`, capped at 30) from Apify,
 *  charged per post. No handle, no key or any failure: none. */
export async function fetchInstagramPosts(opts: {
  instagramUrl: string | null;
  depth: number;
  apifyKey?: string;
  fetchImpl?: FetchImpl;
}): Promise<InstagramPost[]> {
  const handle = instagramHandle(opts.instagramUrl);
  const key = opts.apifyKey?.trim() ?? "";
  const depth = clamp(opts.depth, INSTAGRAM_CAP);
  if (!handle || !key || depth <= 0) return [];
  const fetchImpl = opts.fetchImpl ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetchImpl(
      `https://api.apify.com/v2/acts/apify~instagram-post-scraper/run-sync-get-dataset-items`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ username: [handle], resultsLimit: depth, skipPinnedPosts: true }),
        signal: ctrl.signal,
      },
    );
    if (!res.ok) {
      const body = oneLine(await res.text().catch(() => "")).slice(0, 200);
      console.error(`[images] apify ${res.status} ${body}`);
      return [];
    }
    const data = await res.json();
    const posts = Array.isArray(data) ? data as InstagramPost[] : [];
    charge("apify", posts.length * APIFY_USD.instagramPost, `instagram-post-scraper ${posts.length} posts`);
    return posts;
  } catch (err) {
    const why = ctrl.signal.aborted
      ? "timeout after 60000ms"
      : errorMessage(err).slice(0, 200);
    console.error(`[images] apify ${why}`);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** A kept photo's vision description, stored as its analysis text. */
export type PhotoAnalysis = {
  url: string;
  source: "google" | "instagram";
  text: string;
};

type GalleryRank = {
  urls: string[];
  analyses: PhotoAnalysis[];
};

/** Describes, drops black photos, ranks and keeps the gallery. Vision off, no
 *  key or any failure keeps the gather order and stores no analysis. */
export async function rankGallery(opts: {
  google: string[];
  instagram: string[];
  knobs: ImageKnobs;
  openaiKey?: string;
  fetchImpl?: FetchImpl;
}): Promise<GalleryRank> {
  const knobs = opts.knobs;
  const keep = clamp(knobs.saveTotalImages, GALLERY_CAP);
  const google = httpsOnly(opts.google).slice(0, clamp(knobs.gatherGoogleImages, GOOGLE_CAP));
  const instagram = httpsOnly(opts.instagram);
  const googleSet = new Set(google);
  const photos = dedupe(knobs.visionEnabled
    ? [
      ...google.slice(0, clamp(knobs.analyzeGoogleImages, google.length)),
      ...instagram.slice(0, clamp(knobs.analyzeInstagramImages, instagram.length)),
    ]
    : [...google, ...instagram]);
  if (keep <= 0) return { urls: [], analyses: [] };
  const kept = photos.slice(0, keep);
  const key = opts.openaiKey?.trim() ?? "";
  if (!knobs.visionEnabled || photos.length === 0 || !key) return { urls: kept, analyses: [] };
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const descriptions = await describePhotos(fetchImpl, key, photos, knobs);
    if (!descriptions || descriptions.every((line) => !line)) return { urls: kept, analyses: [] };
    // A black photo (a flyer, a menu, a logo card) never lands on the profile,
    // even when that leaves fewer than `keep`. If every photo is black the run
    // keeps the old order: a profile with no photo is worse than a weak one.
    const shown = photos.map((_, i) => i).filter((i) => !isBlack(descriptions[i]));
    if (shown.length === 0) {
      console.error(`[images] all ${photos.length} photos judged black; kept the gather order`);
      return { urls: kept, analyses: [] };
    }
    const candidates = shown.map((i) => photos[i]);
    const order = await rankPhotos(fetchImpl, key, shown.map((i) => descriptions[i]), knobs);
    const urls = order ? applyPhotoOrder(candidates, order, keep) : candidates.slice(0, keep);
    const saved = new Set(urls);
    const analyses: PhotoAnalysis[] = [];
    for (let i = 0; i < photos.length; i++) {
      const text = (descriptions[i] ?? "").trim();
      const url = photos[i];
      if (!text || !url || !saved.has(url)) continue;
      analyses.push({
        url,
        source: googleSet.has(url) ? "google" : "instagram",
        text,
      });
    }
    return { urls, analyses };
  } catch (err) {
    const why = errorMessage(err);
    console.error(`[images] ${why.slice(0, 200)}`);
    return { urls: kept, analyses: [] };
  }
}

function httpsOnly(urls: string[]): string[] {
  return urls.filter((url) => url.startsWith("https://"));
}

function dedupe(urls: string[]): string[] {
  const out: string[] = [];
  for (const url of urls) {
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

function clamp(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

async function describePhotos(
  fetchImpl: FetchImpl,
  apiKey: string,
  urls: string[],
  knobs: ImageKnobs,
): Promise<string[] | null> {
  // One line per run, not one per photo: the first failure says why.
  let logged = false;
  const failed = (why: string) => {
    if (logged) return;
    logged = true;
    console.error(`[images] vision call failed: ${why.slice(0, 200)}`);
  };
  const descriptions = await Promise.all(urls.map((url) => describeOne(fetchImpl, apiKey, url, knobs, failed)));
  return descriptions.every((line) => !line) ? null : descriptions;
}

async function describeOne(
  fetchImpl: FetchImpl,
  apiKey: string,
  url: string,
  knobs: ImageKnobs,
  failed: (why: string) => void = () => {},
): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: knobs.visionModel,
        ...openaiParams(knobs.visionModel, { temperature: 0, maxTokens: 200 }),
        messages: [{
          role: "user",
          content: [
            { type: "text", text: knobs.imageAnalysisPrompt },
            { type: "image_url", image_url: { url, detail: "low" } },
          ],
        }],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const text = oneLine(await res.text().catch(() => ""));
      failed(`${res.status} ${text.slice(0, 200)}`);
      return "";
    }
    const body = await res.json() as ChatBody;
    charge("openai", openaiUsd(knobs.visionModel, body.usage), `vision ${knobs.visionModel}`);
    return (body.choices?.[0]?.message?.content ?? "").trim();
  } catch (err) {
    failed(errorMessage(err));
    return "";
  } finally {
    clearTimeout(timer);
  }
}

async function rankPhotos(
  fetchImpl: FetchImpl,
  apiKey: string,
  descriptions: string[],
  knobs: ImageKnobs,
): Promise<unknown> {
  const list = descriptions.map((line, index) => `${index}: ${line || "(no description)"}`).join("\n");
  const res = await fetchImpl("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: knobs.sortModel,
      ...openaiParams(knobs.sortModel, { temperature: 0 }),
      messages: [{
        role: "user",
        content:
          `${knobs.imageSortingPrompt}\n\nImages (index: description):\n${list}\n\n` +
          'Return a SINGLE JSON object {"order": [indices best-to-worst]}. ' +
          "Include EVERY index exactly once; do not drop any. No prose, no fences.",
      }],
      response_format: { type: "json_object" },
    }),
    signal: deadline(),
  });
  if (!res.ok) return null;
  const body = await res.json() as ChatBody;
  charge("openai", openaiUsd(knobs.sortModel, body.usage), `sort ${knobs.sortModel}`);
  const text = body.choices?.[0]?.message?.content ?? "";
  try {
    return (JSON.parse(text) as { order?: unknown }).order ?? null;
  } catch {
    return null;
  }
}
