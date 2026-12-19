"use server";

// Objects › Organizations (MESITA-7447): a thin wrapper over
// admin-organizations-list.

import { efInvoke } from "@/lib/supabase-ef";

export type Organization = {
  id: string;
  name: string;
  owner: string;
  email: string | null;
  places: string[];
  members: number;
  createdAt: string;
};

export async function listOrganizations(): Promise<{ ok: true; organizations: Organization[] } | { ok: false; error: string }> {
  const r = await efInvoke<{ organizations?: Organization[] }>("admin-organizations-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, organizations: r.data.organizations ?? [] };
}
