import { z } from "zod";

import { consumerSchema, type Profile } from "@/features/auth";
import { callEdge } from "@/lib/edge";

import { INSTAGRAM_PHOTO_NOT_SAVED } from "./instagram-photo-copy";
import type { Details } from "./model";

/** A mutation with no request id: it writes the same values again, so a
 *  repeat changes nothing. An unknown outcome is settled by re-reading. */
export async function saveMyDetails(details: Details): Promise<Profile> {
  const answer = await callEdge(
    "consumer-web-update-profile",
    {
      first_name: details.firstName,
      last_name: details.lastName,
      sex: details.sex,
      birth_year: details.birthYear,
    },
    z.object({ consumer: consumerSchema }),
    { mutation: true },
  );
  return answer.consumer;
}

/** Private, Public or Public + Instagram. The server refuses a locked account. */
export async function saveSocialLevel(level: "private" | "public" | "instagram"): Promise<Profile> {
  const answer = await callEdge(
    "consumer-web-update-profile",
    { social_level: level },
    z.object({ consumer: consumerSchema }),
    { mutation: true },
  );
  return answer.consumer;
}

/** Names only. Sex and year stay as the profile already has them. */
export async function saveNames(firstName: string, lastName: string, sex: string | null, birthYear: number | null): Promise<Profile> {
  const answer = await callEdge(
    "consumer-web-update-profile",
    {
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      ...(sex ? { sex } : {}),
      ...(birthYear ? { birth_year: birthYear } : {}),
    },
    z.object({ consumer: consumerSchema }),
    { mutation: true },
  );
  return answer.consumer;
}

/** Sign-up's Instagram step (MESITA-5222): the handle, saved unverified,
 *  whether it shows in Social, and the photo yes (MESITA-5233). The server
 *  keeps a minor's hidden and their yes false. Throws when the handle saved
 *  but the yes did not, so the guest stays on the step. */
export async function saveInstagram(handle: string, show: boolean, usePhoto?: boolean): Promise<void> {
  const answer = await callEdge(
    "consumer-web-claim-instagram",
    { action: "set", handle, show, ...(usePhoto === undefined ? {} : { usePhoto }) },
    z.object({ handle: z.string(), photo_saved: z.boolean().nullish().catch(null) }),
    { mutation: true },
  );
  if (answer.photo_saved === false) throw new Error(INSTAGRAM_PHOTO_NOT_SAVED);
}

/** Is the photo copy live (DM channel on and the server flag on)? */
export async function photoCopyLive(signal?: AbortSignal): Promise<boolean> {
  const answer = await callEdge(
    "consumer-web-claim-instagram",
    { action: "channel" },
    z.object({ photoCopyLive: z.boolean().nullish().catch(null) }),
    { signal },
  );
  return answer.photoCopyLive === true;
}

/** Me › Instagram's photo switch (MESITA-5233). */
export async function saveUsePhoto(on: boolean): Promise<Profile> {
  const answer = await callEdge(
    "consumer-web-update-profile",
    { use_instagram_photo: on },
    z.object({ consumer: consumerSchema }),
    { mutation: true },
  );
  return answer.consumer;
}

/** Avatar-only patch after a Storage upload (MESITA-5382, the web's
 *  MESITA-953): `url` is a public object this account just uploaded to
 *  consumer-avatars; the EF refuses anything else. */
export async function saveAvatar(url: string): Promise<Profile> {
  const answer = await callEdge(
    "consumer-web-update-profile",
    { avatar_url: url },
    z.object({ consumer: consumerSchema }),
    { mutation: true },
  );
  return answer.consumer;
}

/** Me › Phone (MESITA-5349): a new number, saved Not verified, or null to
 *  remove it. The answer carries phone_verified. */
export async function savePhone(phone: string | null): Promise<Profile> {
  const answer = await callEdge(
    "consumer-web-update-profile",
    { phone },
    z.object({ consumer: consumerSchema }),
    { mutation: true },
  );
  return answer.consumer;
}
