import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { callEdge, EdgeError } from "@/lib/edge";
import { isAppLanguage } from "@/lib/i18n/language";

import type { Profile } from "./model";
import type { ShareClaim } from "./share";

const text = z.string().nullish().catch(null);

/** Only the id is needed; everything else a newer backend drops reads null. */
export const consumerSchema = z
  .object({
    id: z.string(),
    first_name: text,
    last_name: text,
    full_name: text,
    avatar_url: text,
    social_level: text,
    social_lock: text,
    sex: text,
    birth_year: z.number().nullish().catch(null),
    birthday: text,
    phone: text,
    phone_verified: z.boolean().nullish().catch(null),
    instagram_handle: text,
    instagram_proved_at: text,
    instagram_vip_status: text,
    instagram_followers_count: z.number().nullish().catch(null),
    use_instagram_photo: z.boolean().nullish().catch(null),
    instagram_photo_state: z.enum(["not_live", "off", "kept", "own_photo", "copied", "pending", "upload"]).nullish().catch(null),
    locale: z.unknown().optional(),
  })
  .transform(
    (c): Profile => ({
      id: c.id,
      firstName: c.first_name ?? null,
      lastName: c.last_name ?? null,
      fullName: c.full_name ?? null,
      avatarUrl: c.avatar_url ?? null,
      socialLevel: c.social_level === "private" || c.social_level === "public" || c.social_level === "instagram" ? c.social_level : null,
      socialLock: c.social_lock === "minor" || c.social_lock === "no_birth_year" ? c.social_lock : null,
      sex: c.sex ?? null,
      birthYear: c.birth_year ?? null,
      birthday: c.birthday ?? null,
      phone: c.phone ?? null,
      phoneVerified: c.phone_verified === true,
      instagramHandle: c.instagram_handle ?? null,
      instagramProvedAt: c.instagram_proved_at ?? null,
      instagramVipStatus:
        c.instagram_vip_status === "eligible" ||
        c.instagram_vip_status === "not_enough" ||
        c.instagram_vip_status === "not_public" ||
        c.instagram_vip_status === "unconfirmed"
          ? c.instagram_vip_status
          : null,
      instagramFollowers: c.instagram_followers_count ?? null,
      usePhoto: c.use_instagram_photo === true,
      instagramPhotoState: c.instagram_photo_state ?? null,
      locale: isAppLanguage(c.locale) ? c.locale : null,
    }),
  );

/** The flags beside the row (MESITA-5734/5827, `realtime` MESITA-5814); an
 *  older EF without them reads as every flag off. */
const flagsSchema = z
  .object({ guest_language: z.boolean().nullish().catch(null), realtime: z.boolean().nullish().catch(null) })
  .nullish()
  .catch(null);

/** A read. Answers a suspended guest too. */
export async function getMyProfile(signal?: AbortSignal): Promise<Profile> {
  const answer = await callEdge("consumer-profile-get", {}, z.object({ consumer: consumerSchema, flags: flagsSchema }), { signal });
  return {
    ...answer.consumer,
    guestLanguage: answer.flags?.guest_language === true,
    realtime: answer.flags?.realtime === true,
  };
}

/** A mutation with no request id: it makes the guest's row once and stamps
 *  the role, so running it again changes nothing. `share`: the share link
 *  this install opened (MESITA-5060); a new account is credited to it once. */
export async function recordSignIn(share: ShareClaim | null = null): Promise<{ onboarded: boolean }> {
  return callEdge("consumer-phone-signin", share ? { share } : {}, z.object({ onboarded: z.boolean() }), { mutation: true });
}

/** The Pay QR door (MESITA-3526): the name of the place a table QR points
 *  at, for the sign-in headline; null for an unknown or hidden place. */
export function readPayPlaceName(placeId: string, signal?: AbortSignal): Promise<string | null> {
  return callEdge("consumer-pay-place-name-get", { place_id: placeId }, z.object({ name: z.string().nullish().catch(null) }), { signal }).then(
    (answer) => answer.name?.trim() || null,
  );
}

/** A friend's gift link before sign-in (MESITA-4229), for the sign-in
 *  headline: open or claimed, its amount and place; null for any other
 *  status (a taken-back link answers with no amount, MESITA-6455). */
export type SignGift = { claimed: boolean; amountCents: number; currency: string; placeName: string | null };

export function readGiftPreview(token: string, signal?: AbortSignal): Promise<SignGift | null> {
  return callEdge(
    "consumer-gift-preview-get",
    { token },
    z.object({
      gift: z.object({
        status: z.string().nullish().catch(null),
        amount_cents: z.number().nullish().catch(null),
        currency: z.string().catch("mxn"),
        place: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
      }),
    }),
    { signal },
  ).then(({ gift }) => {
    if (gift.status !== "open" && gift.status !== "claimed") return null;
    if (typeof gift.amount_cents !== "number") return null;
    return {
      claimed: gift.status === "claimed",
      amountCents: gift.amount_cents,
      currency: gift.currency,
      placeName: gift.place?.name ?? null,
    };
  });
}

/** A mutation with no request id: an account already closed answers 410. */
/** `confirmed`: the guest read what Mesita still has to pay them (unpaidRefund). */
export async function deleteMyAccount(confirmed = false): Promise<void> {
  await callEdge("consumer-account-delete", confirmed ? { confirm_unpaid_refund: true } : {}, z.object({}), { mutation: true });
}

/** MESITA-7124: the refusal that says Mesita still has to pay this guest for
 *  locked credit, as "MX$190", and the Refund tickets it is paid through; null for every other failure. The screen says
 *  so and asks again. */
export function unpaidRefund(err: unknown): { amount: string; refundIds: string[] } | null {
  if (!(err instanceof EdgeError) || err.code !== "unpaid_refund") return null;
  const read = z.array(z.object({ currency: z.string(), amount_cents: z.number() })).safeParse(err.body.refunds);
  if (!read.success || read.data.length === 0) return null;
  return {
    amount: read.data.map((r) => moneyLabel(r.amount_cents, r.currency)).join(" + "),
    refundIds: z.array(z.string()).catch([]).parse(err.body.refund_ids),
  };
}
