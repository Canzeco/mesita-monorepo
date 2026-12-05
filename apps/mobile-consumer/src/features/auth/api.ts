import { z } from "zod";

import { callEdge } from "@/lib/edge";
import { isAppLanguage } from "@/lib/i18n/language";

import type { Profile } from "./model";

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
    phone: text,
    phone_verified: z.boolean().nullish().catch(null),
    guest_class: text,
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
      phone: c.phone ?? null,
      phoneVerified: c.phone_verified === true,
      isVip: c.guest_class === "vip",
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
 *  the role, so running it again changes nothing. */
export async function recordSignIn(): Promise<{ onboarded: boolean }> {
  return callEdge("consumer-phone-signin", {}, z.object({ onboarded: z.boolean() }), { mutation: true });
}

/** A mutation with no request id: an account already closed answers 410. */
export async function deleteMyAccount(): Promise<void> {
  await callEdge("consumer-account-delete", {}, z.object({}), { mutation: true });
}
