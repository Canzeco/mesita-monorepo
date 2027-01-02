import { z } from "zod";

import { consumerSchema, type Profile } from "@/features/auth";
import { callEdge } from "@/lib/edge";
import i18n from "@/lib/i18n/config";

import type { Details } from "./model";

/** A mutation with no request id: it writes the same values again, so a
 *  repeat changes nothing. An unknown outcome is settled by re-reading. */
async function updateProfile(body: Record<string, unknown>): Promise<Profile> {
  const answer = await callEdge("consumer-profile-update", body, z.object({ consumer: consumerSchema }), { mutation: true });
  return answer.consumer;
}

export function saveMyDetails(details: Details): Promise<Profile> {
  return updateProfile({
    first_name: details.firstName,
    last_name: details.lastName,
    sex: details.sex,
    birth_year: details.birthYear,
  });
}

/** Private or Public (MESITA-6264; "instagram" is never written, MESITA-6292).
 *  The server refuses a locked account. */
export function saveSocialLevel(level: "private" | "public"): Promise<Profile> {
  return updateProfile({ social_level: level });
}

/** Sign-up's Instagram step (MESITA-5222): the handle, saved unverified, and
 *  whether the people who run a place see it. The server keeps a minor's hidden. Throws when
 *  the server answers `photo_saved: false`, so the guest stays on the step. */
export async function saveInstagram(handle: string, show: boolean): Promise<void> {
  const answer = await callEdge(
    "consumer-instagram-claim",
    { action: "set", handle, show },
    z.object({ handle: z.string(), photo_saved: z.boolean().nullish().catch(null) }),
    { mutation: true },
  );
  if (answer.photo_saved === false) throw new Error(i18n.t("me.instagram.photoNotSaved"));
}

/** Me › Instagram's photo switch (MESITA-5233). */
export function saveUsePhoto(on: boolean): Promise<Profile> {
  return updateProfile({ use_instagram_photo: on });
}

/** Avatar-only patch after a Storage upload (MESITA-5382, the web's
 *  MESITA-953): `url` is a public object this account just uploaded to
 *  consumer-avatars; the EF refuses anything else. */
export function saveAvatar(url: string): Promise<Profile> {
  return updateProfile({ avatar_url: url });
}

/** Me › Phone (MESITA-5349): a new number, saved Not verified, or null to
 *  remove it. The answer carries phone_verified. */
export function savePhone(phone: string | null): Promise<Profile> {
  return updateProfile({ phone });
}
