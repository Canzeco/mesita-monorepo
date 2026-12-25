// Where a Rewards card's picture is kept, and who draws it (MESITA-7704).
//
// The public bucket `reward-cards`, one object per place, photo, layout and
// state:
//
//   <place id>/<version>/<layout>-<filled>-of-<total>.png
//   brand/<RENDERER>/<layout>-<filled>-of-<total>.png     no photo to draw
//
//   version  the first 12 hex of SHA-256(photo address) + "-" + RENDERER. A new
//            photo is a new version, so every state is drawn again from it.
//
// A name is never rewritten with another picture, so it is cached for a year,
// and nothing has to be invalidated. Old versions stay behind.
//
// The card's door never draws and never waits: it answers the address of a
// picture that is ready, or null and asks for it in the background.
// `reward_card_pictures` holds what is ready and lets one caller at a time ask
// (reward_card_picture_claim). internal-reward-card-draw does the drawing, in
// its own function, so a draw that runs out of memory takes no guest's card
// with it. This file must not import the renderer.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { runInBackground } from "../core/background.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import type { CardLayout } from "./card-picture.ts";

export const CARD_PICTURE_BUCKET = "reward-cards";
/** Bump when the drawing changes: every card is then drawn again. */
export const RENDERER = "r1";

export type CardPictureAsk = {
  place_id: string;
  /** The place's profile photo, or null for the brand card. */
  photo_url: string | null;
  layout: CardLayout;
  filled: number;
  total: number;
};

const stateName = (a: Pick<CardPictureAsk, "layout" | "filled" | "total">) => `${a.layout}-${a.filled}-of-${a.total}.png`;

export function brandPicturePath(a: Pick<CardPictureAsk, "layout" | "filled" | "total">): string {
  return `brand/${RENDERER}/${stateName(a)}`;
}

/** The object's name in the bucket. */
export async function cardPicturePath(a: CardPictureAsk): Promise<string> {
  if (!a.photo_url) return brandPicturePath(a);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(a.photo_url));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${a.place_id}/${hex.slice(0, 12)}-${RENDERER}/${stateName(a)}`;
}

export function cardPictureUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${CARD_PICTURE_BUCKET}/${path}`;
}

export type PictureDeps = {
  supabaseUrl: string;
  /** The object that answers for this path once drawn, or null. */
  readStored: (path: string) => Promise<string | null>;
  /** True for the one caller that may draw it now. */
  claim: (path: string) => Promise<boolean>;
  draw: (ask: CardPictureAsk) => Promise<void>;
  background: (task: Promise<unknown>) => void;
};

/** The picture's address when it is ready, else null while it is drawn in the
 *  background. Never throws: a card without its picture is still a card. */
export async function cardPicture(deps: PictureDeps, ask: CardPictureAsk): Promise<string | null> {
  try {
    const path = await cardPicturePath(ask);
    const stored = await deps.readStored(path);
    if (stored) return cardPictureUrl(deps.supabaseUrl, stored);
    deps.background((async () => {
      if (await deps.claim(path)) await deps.draw(ask);
    })());
  } catch (e) {
    console.error("[reward-card-picture]", JSON.stringify({ place_id: ask.place_id, error: e instanceof Error ? e.message : String(e) }));
  }
  return null;
}

/** The picture's address, waiting a few seconds for a draw that is under way
 *  (MESITA-7706). A wallet pass is fetched once and kept, so unlike the page
 *  it is worth a short wait; null when the picture still is not there. */
export async function cardPictureWhenReady(deps: PictureDeps, ask: CardPictureAsk, waitMs = 6_000, stepMs = 1_500): Promise<string | null> {
  const until = Date.now() + waitMs;
  for (;;) {
    const url = await cardPicture(deps, ask);
    if (url || Date.now() + stepMs > until) return url;
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

export function pictureDeps(fnName: string, env: EFEnv, admin: SupabaseClient): PictureDeps {
  return {
    supabaseUrl: env.url,
    readStored: async (path) => {
      const { data, error } = await admin.from("reward_card_pictures").select("stored_path").eq("path", path).maybeSingle();
      if (error) throw new Error(`reward_card_pictures_read: ${error.message}`);
      return (data as { stored_path: string | null } | null)?.stored_path ?? null;
    },
    claim: async (path) => {
      const { data, error } = await admin.rpc("reward_card_picture_claim", { p_path: path });
      if (error) throw new Error(`reward_card_picture_claim: ${error.message}`);
      return data === true;
    },
    draw: async (ask) => {
      const r = await invokeInternalCaller(env, fnName, "internal-reward-card-draw", ask);
      if (!r.ok) throw new Error(`internal-reward-card-draw: ${r.status} ${r.error}`);
    },
    background: runInBackground,
  };
}
