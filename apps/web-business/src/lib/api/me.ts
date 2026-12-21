"use server";

// The signed-in person's own name and photo (MESITA-7562): the guest app's
// door, consumer-profile-update, so a business account and a guest are one
// person with one face. Edition checks a new name or photo before it shows.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";

export async function saveMyName(firstName: string, lastName: string): Promise<Result<null>> {
  const r = await efInvoke("consumer-profile-update", { first_name: firstName.trim(), last_name: lastName.trim() });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** `url`: a public consumer-avatars object this account just uploaded. */
export async function saveMyPhoto(url: string): Promise<Result<null>> {
  const r = await efInvoke("consumer-profile-update", { avatar_url: url });
  return r.ok ? { ok: true, data: null } : fail(r);
}
