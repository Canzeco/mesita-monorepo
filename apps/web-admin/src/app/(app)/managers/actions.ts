"use server";

// Manage › Managers (MESITA-5386): a thin wrapper over admin-web-list-managers.

import { efInvoke } from "@/lib/supabase-ef";

/** One person-and-place row as admin-web-list-managers returns it. */
export type Manager = {
  id: string;
  consumerId: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  placeId: string;
  place: string;
  role: string | null;
  method: string | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
};

export async function listManagers(): Promise<{ ok: true; managers: Manager[] } | { ok: false; error: string }> {
  const r = await efInvoke<{ managers?: Manager[] }>("admin-web-list-managers", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, managers: r.data.managers ?? [] };
}
