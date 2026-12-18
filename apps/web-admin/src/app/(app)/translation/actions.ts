"use server";

// Translation (MESITA-7421): the texts of one side's apps, read, saved and
// drafted through the admin-texts-* Edge Functions.

import { efInvoke } from "@/lib/supabase-ef";
import type { Audience, Draft, TextChange, TextRow } from "./texts";

type Rows = { ok: true; rows: TextRow[] } | { ok: false; error: string };

export async function listTexts(audience: Audience): Promise<Rows> {
  const r = await efInvoke<{ rows: TextRow[] }>("admin-texts-get", { audience });
  return r.ok ? { ok: true, rows: r.data.rows } : { ok: false, error: r.error };
}

/** Saves every change or none; answers the rows as they now stand. */
export async function saveTexts(audience: Audience, changes: TextChange[]): Promise<Rows> {
  const r = await efInvoke<{ rows: TextRow[] }>("admin-texts-save", { audience, changes });
  return r.ok ? { ok: true, rows: r.data.rows } : { ok: false, error: r.error };
}

/** Drafts Spanish for these texts. Saves nothing. */
export async function translateTexts(
  audience: Audience,
  items: { app: string; key: string; english: string }[],
): Promise<{ ok: true; drafts: Draft[] } | { ok: false; error: string }> {
  const r = await efInvoke<{ drafts: Draft[] }>("admin-texts-translate", { audience, items });
  return r.ok ? { ok: true, drafts: r.data.drafts } : { ok: false, error: r.error };
}
