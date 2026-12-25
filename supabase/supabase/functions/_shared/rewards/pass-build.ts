// A Rewards card as a wallet pass, built from its row (MESITA-7706).
//
// One read makes the card (`readPassCard`): the same state the page draws
// (guest-card.ts), the same code in the QR, the same "Powered by Mesita".
// From it: Apple's .pkpass, signed here, and Google's object and save link.
// The picture is the one the page shows (pictures.md); a pass waits a few
// seconds for a draw under way and goes without the picture if it is late.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { readPlaces } from "../places/place-read.ts";
import { cardCodeUrl, mintCardCode, passAuthToken, placeCardUrl } from "./card-code.ts";
import { type CardPictureAsk, cardPictureWhenReady, pictureDeps } from "./card-picture-store.ts";
import { readRewardsGate } from "./gate.ts";
import { cardState, WITH_QR } from "./guest-card.ts";
import { type AppleSigner, buildPkpass } from "./pass-apple-sign.ts";
import { applePassFiles, googleObject, type PassCard, stripFile } from "./pass-card.ts";
import type { Bytes } from "./pass-der.ts";
import { saveGoogleObject } from "./pass-google-api.ts";
import { GOOGLE_SAVE_ORIGIN, type GoogleSigner, signSaveJwt } from "./pass-google-sign.ts";
import { passIcons } from "./pass-icons.ts";
import { type MembershipRow, poweredBy, readRewardPlace, readRewardSettings } from "./rewards.ts";

export type PassCtx = { fnName: string; env: EFEnv; admin: SupabaseClient };

/** Apple's functions directory: the address a pass calls back. It is written
 *  into every pass, so it must never move; REWARD_PASS_SERVICE_URL names
 *  another one for a test project. */
export const PASS_SERVICE_FUNCTION = "public-reward-pass-serve";
export function passServiceUrl(env: Pick<EFEnv, "url">, read: (n: string) => string | undefined = (n) => Deno.env.get(n)): string {
  return `${(read("REWARD_PASS_SERVICE_URL") || `${env.url.replace(/\/+$/, "")}/functions/v1/${PASS_SERVICE_FUNCTION}`).replace(/\/+$/, "")}/`;
}

async function readSpot(admin: SupabaseClient, placeId: string): Promise<{ lat: number; lng: number } | null> {
  const { data, error } = await readPlaces(admin, "lat, lng").eq("id", placeId).maybeSingle();
  if (error) throw new Error(`reward_place_spot_read: ${error.message}`);
  const r = data as { lat?: number | null; lng?: number | null } | null;
  return typeof r?.lat === "number" && typeof r?.lng === "number" ? { lat: r.lat, lng: r.lng } : null;
}

export type PassRead = { card: PassCard; picture: Omit<CardPictureAsk, "layout"> };

/** The card a pass shows, as it stands now. Null when its place is gone.
 *  Throws when the switches cannot be read: a pass is never built on a guess. */
export async function readPassCard(admin: SupabaseClient, m: MembershipRow, secret: string): Promise<PassRead | null> {
  const [gate, place, settings] = await Promise.all([readRewardsGate(admin, m.place_id), readRewardPlace(admin, m.place_id), readRewardSettings(admin, m.place_id)]);
  if (!gate) throw new Error("reward_pass: the switches could not be read");
  if (!place) return null;
  // A card left part-filled at a place whose card is off has no state on the
  // page (the guest sees "no card here"); in a wallet it is still a left card.
  const state = cardState({ rewards: gate.on, place: settings.enabled && place.open }, m) ?? "left";
  const shown = WITH_QR.includes(state);
  return {
    card: {
      membershipId: m.id,
      placeName: place.name ?? "Mesita",
      visits: m.visits,
      visitsToFill: m.visits_to_fill,
      state,
      url: shown ? cardCodeUrl(await mintCardCode(secret, m.id, m.code_epoch)) : null,
      rewardLine: settings.reward_line,
      poweredBy: poweredBy(place, gate.premierOn),
      pageUrl: placeCardUrl(place.id),
      near: shown && settings.nearby_notice ? await readSpot(admin, place.id) : null,
    },
    picture: { place_id: place.id, photo_url: place.photo, filled: m.visits, total: m.visits_to_fill },
  };
}

async function fetchPicture(url: string | null): Promise<Bytes | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** The signed .pkpass of a card. `whole` is false when it went out without
 *  its picture, so the caller does not tell Wallet to keep it. */
export async function applePass(ctx: PassCtx, signer: AppleSigner, secret: string, m: MembershipRow, read: PassRead): Promise<{ pkpass: Bytes; whole: boolean }> {
  const strip = stripFile(await fetchPicture(await cardPictureWhenReady(pictureDeps(ctx.fnName, ctx.env, ctx.admin), { ...read.picture, layout: "apple" })));
  const files = {
    ...applePassFiles(read.card, { passTypeId: signer.passTypeId, teamId: signer.teamId, webServiceUrl: passServiceUrl(ctx.env), authToken: await passAuthToken(secret, m.id, m.code_epoch) }),
    ...passIcons(),
    ...strip,
  };
  return { pkpass: await buildPkpass(signer, files), whole: Object.keys(strip).length > 0 };
}

/** The card as Google's object, with its picture's address when it is ready. */
export async function googlePassObject(ctx: PassCtx, signer: GoogleSigner, read: PassRead): Promise<Record<string, unknown>> {
  const hero = await cardPictureWhenReady(pictureDeps(ctx.fnName, ctx.env, ctx.admin), { ...read.picture, layout: "google" });
  // Mesita's mark, drawn by the guest web from the brand (apple-icon).
  return googleObject(read.card, signer.issuerId, { logo: `${new URL(read.card.pageUrl).origin}/apple-icon`, hero });
}

/** The "Save to Google Wallet" link for a card Google already holds. The JWT
 *  names the object and carries nothing of it. */
export async function googleSaveLink(signer: GoogleSigner, object: Record<string, unknown>, origin: string, at = new Date()): Promise<string> {
  return `${GOOGLE_SAVE_ORIGIN}${await signSaveJwt(signer, { genericObjects: [{ id: object.id, classId: object.classId }] }, [origin], at)}`;
}

/** Writes the card to Google and answers its save link. */
export async function googleSaveUrl(ctx: PassCtx, signer: GoogleSigner, read: PassRead): Promise<string> {
  const object = await googlePassObject(ctx, signer, read);
  await saveGoogleObject(signer, object);
  return await googleSaveLink(signer, object, new URL(read.card.pageUrl).origin);
}
