import { z } from "zod";

import { consumerSchema, type Profile } from "@/features/auth";
import { callEdge } from "@/lib/edge";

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

/** Private or Public (MESITA-6264).
 *  The server refuses a locked account. */
export function saveSocialLevel(level: "private" | "public"): Promise<Profile> {
  return updateProfile({ social_level: level });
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
