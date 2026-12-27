"use server";

// A place's notifications to its card holders (MESITA-8067): the send and
// the list of what was sent. Server actions over business-notices-*; the
// server decides who may send, checks the words and keeps the weekly limit.

import { type Result, fail } from "@/lib/api/core";
import type { Notice, NoticesPage } from "@/lib/notices";
import { efInvoke } from "@/lib/supabase-ef";

export async function listNotices(placeId: string, before: string | null = null): Promise<Result<NoticesPage>> {
  const r = await efInvoke<{ ok: true } & NoticesPage>("business-notices-list", { place_id: placeId, ...(before ? { before } : {}) });
  return r.ok ? { ok: true, data: { rows: r.data.rows ?? [], next: r.data.next ?? null, timezone: r.data.timezone } } : fail(r);
}

/** `id` is this press's own id: a second press of one Send sends once. */
export async function sendNotice(placeId: string, id: string, body: string): Promise<Result<Notice>> {
  const r = await efInvoke<{ ok: true; id: string; recipients: number; at: string }>("business-notices-send", { place_id: placeId, id, body });
  return r.ok ? { ok: true, data: { id: r.data.id, at: r.data.at, body, recipients: r.data.recipients } } : fail(r);
}
