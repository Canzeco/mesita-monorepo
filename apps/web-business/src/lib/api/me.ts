"use server";

// The signed-in person's own Business name and photo (MESITA-7576):
// business-me-update writes Business's own row, never the guest profile.
// Edition checks a new name or photo before it shows.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";

export async function saveMyName(firstName: string, lastName: string): Promise<Result<null>> {
  const r = await efInvoke("business-me-update", { first_name: firstName.trim(), last_name: lastName.trim() });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** `url`: a public business-avatars object this account just uploaded. */
export async function saveMyPhoto(url: string): Promise<Result<null>> {
  const r = await efInvoke("business-me-update", { avatar_url: url });
  return r.ok ? { ok: true, data: null } : fail(r);
}
