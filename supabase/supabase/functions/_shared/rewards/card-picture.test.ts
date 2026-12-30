// The card pictures' unwanted outcomes (MESITA-7704): a photo enlarged, a
// passing fault kept as the place's picture for good, a photo fetched from
// somewhere else, a draw that holds up or breaks the guest's card.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { resizedPhotoUrl } from "../places/photo-sizes.ts";
import { cardPictureSvg, photoScale } from "./card-picture.ts";
import { type DrawDeps, drawCardPicture, readAsk, readPhoto } from "./card-picture-draw.ts";
import { readRenderer } from "../core/image-renderer.ts";
import { type CardPictureAsk, cardPicture, cardPicturePath, type PictureDeps } from "./card-picture-store.ts";

const BASE = "https://x.supabase.co";
const PHOTO = `${BASE}/storage/v1/object/public/place-images/images/a.jpg`;
const PLACE = "99999999-2222-4333-8444-555555555555";
const ask = (over: Partial<CardPictureAsk> = {}): CardPictureAsk => ({ place_id: PLACE, photo_url: PHOTO, layout: "apple", filled: 3, total: 7, ...over });

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(24);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x89504e47); v.setUint32(4, 0x0d0a1a0a); v.setUint32(16, width); v.setUint32(20, height);
  return b;
}
const answering = (body: BodyInit | null, init: ResponseInit = {}) => (() => Promise.resolve(new Response(body, init))) as unknown as typeof fetch;

Deno.test("scale: a photo is never enlarged; Apple falls to 2x, then to the brand card", () => {
  assertEquals(photoScale("apple", { width: 1125, height: 432 }), 3);
  assertEquals(photoScale("apple", { width: 1032, height: 432 }), 2);
  assertEquals(photoScale("apple", { width: 749, height: 432 }), null);
  assertEquals(photoScale("google", { width: 1031, height: 336 }), null);
  const small = { dataUri: "data:x", width: 160, height: 120 };
  assertEquals(cardPictureSvg({ layout: "apple", filled: 1, total: 5, photo: small }).usesPhoto, false);
});

Deno.test("photo: only from our own Storage, through the resizer", () => {
  const size = { width: 1125, height: 432, resize: "cover", quality: 88 } as const;
  assertEquals(resizedPhotoUrl(BASE, PHOTO, size), `${BASE}/storage/v1/render/image/public/place-images/images/a.jpg?width=1125&height=432&resize=cover&quality=88`);
  for (const bad of ["https://evil.example/a.jpg", `${BASE}.evil.example/storage/v1/object/public/a/b.jpg`, `${BASE}/storage/v1/object/public/a/../../../b`, `${PHOTO}?x=1`, `${BASE}/storage/v1/object/public/a`]) {
    assertEquals(resizedPhotoUrl(BASE, bad, size), null, bad);
  }
});

Deno.test("photo: too small is the brand card; anything unreadable is a failure, never the brand card", async () => {
  assertEquals((await readPhoto(BASE, PHOTO, "apple", answering(png(1125, 432) as BodyInit)))?.width, 1125);
  assertEquals(await readPhoto(BASE, PHOTO, "apple", answering(png(160, 120) as BodyInit)), null);
  // Wider than the picture: 1125x375 whole would draw at 2x, so it is asked for cut.
  const wide = ((url: string) => Promise.resolve(new Response((url.includes("cover") ? png(1125, 432) : png(1125, 375)) as BodyInit))) as unknown as typeof fetch;
  assertEquals((await readPhoto(BASE, PHOTO, "apple", wide))?.height, 432);
  await assertRejects(() => readPhoto(BASE, PHOTO, "apple", answering(null, { status: 404 })), Error, "photo 404");
  await assertRejects(() => readPhoto(BASE, PHOTO, "apple", answering("RIFF....WEBPVP8 ", { headers: { "content-type": "image/webp" } })), Error, "image/webp");
  await assertRejects(() => readPhoto(BASE, "https://evil.example/a.jpg", "apple", answering(png(1125, 432) as BodyInit)), Error, "not in Mesita's Storage");
});

Deno.test("draw: kept under its own name, the brand card under the brand's, a fault nowhere", async () => {
  const run = async (photo: DrawDeps["photo"], over: Partial<CardPictureAsk> = {}) => {
    const stored: string[] = [];
    const done: unknown[] = [];
    const deps: DrawDeps = { photo, render: () => Promise.resolve(new Uint8Array([1])), store: (p) => { stored.push(p); return Promise.resolve(); }, done: (...a) => { done.push(a); return Promise.resolve(); } };
    const at = await drawCardPicture(deps, ask(over)).catch((e: Error) => e.message);
    return { at, stored, done };
  };
  const path = await cardPicturePath(ask());
  const brand = "brand/r1/apple-3-of-7.png";
  assertEquals(await run(() => Promise.resolve({ dataUri: "data:x", width: 1125, height: 432 })), { at: path, stored: [path], done: [[path, path, null]] });
  assertEquals(await run(() => Promise.resolve(null)), { at: brand, stored: [brand], done: [[path, brand, null]] });
  assertEquals(await run(() => Promise.reject(new Error("photo 404"))), { at: "photo 404", stored: [], done: [[path, null, "photo 404"]] });
  assertEquals((await run(() => Promise.reject(new Error("never asked")), { photo_url: null })).stored, [brand]);
});

Deno.test("name: a new photo or a new state is a new picture", async () => {
  const names = await Promise.all([ask(), ask({ photo_url: `${PHOTO}2` }), ask({ filled: 4 }), ask({ total: 8 }), ask({ layout: "google" })].map(cardPicturePath));
  assertEquals(new Set(names).size, 5);
});

Deno.test("card: the door answers a stored picture, else null at once, and draws only what it claimed", async () => {
  const run = async (over: Partial<PictureDeps>) => {
    let drawn = 0;
    const tasks: Promise<unknown>[] = [];
    const deps: PictureDeps = { supabaseUrl: BASE, readStored: () => Promise.resolve(null), claim: () => Promise.resolve(true), draw: () => { drawn++; return Promise.resolve(); }, background: (t) => { tasks.push(t); }, ...over };
    const url = await cardPicture(deps, ask());
    await Promise.allSettled(tasks);
    return [url, drawn];
  };
  assertEquals(await run({ readStored: () => Promise.resolve("brand/x.png") }), [`${BASE}/storage/v1/object/public/reward-cards/brand/x.png`, 0]);
  assertEquals(await run({}), [null, 1]);
  assertEquals(await run({ claim: () => Promise.resolve(false) }), [null, 0]);
  assertEquals(await run({ readStored: () => Promise.reject(new Error("down")) }), [null, 0]);
});

Deno.test("renderer: bytes with another hash never run, and are not kept", async () => {
  let kept = 0;
  await assertRejects(() => readRenderer(BASE, () => { kept++; return Promise.resolve(); }, answering("not the renderer")), Error, "could not be loaded");
  assertEquals(kept, 0);
});

Deno.test("ask: only a state a card can be in", () => {
  assertEquals(readAsk({ ...ask() }), ask());
  for (const bad of [{ total: 8 }, { filled: 8 }, { filled: -1 }, { filled: 1.5 }, { layout: "x" }, { place_id: "../x" }, { photo_url: 4 }]) assertEquals(readAsk({ ...ask(), ...bad }), null);
});
