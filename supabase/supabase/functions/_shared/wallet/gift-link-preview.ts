// A gift link's card before sign-in: state, amount, place and sender, behind
// the shared cap on wrong keys (consumer-gift-preview-get, MESITA-5448). A
// taken-back link answers its status alone (MESITA-6455).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { anonClient, type EFEnv } from "../core/auth.ts";
import { GIFT_MISS_CAP, giftGuardAttempt, giftGuardHit, giftPreview, type GiftRow, upgradeLegacyGiftHash } from "./gift.ts";
import { hmacGiftToken } from "./gift-seal.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";

/** A link's answer changes when someone takes it: never cache it. */
function noStore(res: Response): Response {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/** The preview of the link whose key is `token`; 404 gone for anything else. */
export async function previewGift(env: EFEnv, admin: SupabaseClient, token: string): Promise<Response> {
  // A 6-character key can be guessed (MESITA-4390): past GIFT_MISS_CAP.preview
  // wrong keys in an hour, the preview answers nothing for anyone (a link
  // then unfurls as the Mesita card; taking it still works signed in).
  const gone = () => noStore(json({ ok: false, code: "gone", error: "That link isn't here." }, 404));
  // The attempt is counted with the cap check in one call, before the
  // lookup; a real link gives its attempt back. A guard that cannot answer
  // shows nothing (MESITA-6198).
  if ((await giftGuardAttempt(admin, "preview", GIFT_MISS_CAP.preview)) !== "open") return gone();

  const tokenHash = await hmacGiftToken(token, env.serviceKey);
  const read = () =>
    admin
      .from("wallet_gifts")
      .select("place_id, amount_cents, currency, status, livemode, sender_id")
      .eq("token_hash", tokenHash)
      .maybeSingle();
  let { data, error } = await read();
  // A key stored under the old SHA-256 is moved to its HMAC once, then read.
  if (!error && !data && await upgradeLegacyGiftHash(admin, token, tokenHash)) ({ data, error } = await read());
  if (error) return json({ ok: false, error: `gift: ${error.message}` }, 500);

  const row = data as GiftRow | null;
  if (row) await giftGuardHit(admin, "preview");
  const preview = giftPreview(row, paymentsLivemode());
  if (!row || !preview) return gone();
  // MESITA-6455: a taken-back link says only that: no amount, no place, no
  // sender, and neither is read.
  if (preview.status === "taken_back") return noStore(json({ ok: true, gift: { status: "taken_back" } }));

  // The place and the sender are niceties: a failed read still answers,
  // without them. THE LINK'S CARD (Pato, 2026-11-18, MESITA-4363: "the
  // image must be the actual gift card and place"; "Yes, show sender"): the
  // place's first photo and the sender's first name and photo, so the chat
  // preview can draw the gift. Every profile is public (MESITA-4690), so the
  // photo shows to anyone with the link; the first name is what the gift
  // itself already says.
  const [{ data: place, error: placeError }, sender] = await Promise.all([
    readPlaces(anonClient(env), "name, photos, profile_photo").eq("id", row.place_id).maybeSingle(),
    row.sender_id
      ? admin
        .from("consumers")
        .select("first_name, avatar_url, deleted_at")
        .eq("id", row.sender_id)
        .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (placeError) console.error("[consumer-gift-preview-get] place:", placeError.message);
  if (sender.error) console.error("[consumer-gift-preview-get] sender:", sender.error.message);
  const p = place as { name?: unknown; photos?: unknown; profile_photo?: unknown } | null;
  const name = typeof p?.name === "string" && p.name.trim() ? p.name.trim() : null;
  const firstPhoto = Array.isArray(p?.photos) ? p.photos.find((x) => typeof x === "string" && x.startsWith("https://")) : null;
  const photo = (typeof firstPhoto === "string" ? firstPhoto : null) ??
    (typeof p?.profile_photo === "string" && p.profile_photo.startsWith("https://") ? p.profile_photo : null);
  const c = sender.data as
    | { first_name?: string | null; avatar_url?: string | null; deleted_at?: string | null }
    | null;
  const senderName = c && !c.deleted_at && c.first_name?.trim() ? c.first_name.trim() : null;
  const senderPhoto = senderName && c?.avatar_url?.startsWith("https://") ? c.avatar_url : null;

  return noStore(json({
    ok: true,
    gift: {
      ...preview,
      place: name ? { name, photo } : null,
      sender: senderName ? { firstName: senderName, photo: senderPhoto } : null,
    },
  }));
}
