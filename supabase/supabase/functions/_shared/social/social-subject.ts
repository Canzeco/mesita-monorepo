// MESITA-4942: Social names a person by the event the guest tapped
// (place, kind, time). The client never sends another member's id.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isMesitaPlaceId } from "./place-activity.ts";

const KINDS = ["saved", "viewed"] as const;

export async function subjectOf(
  admin: SupabaseClient,
  placeId: unknown,
  kind: unknown,
  at: unknown,
): Promise<{ ok: true; id: string } | { ok: false; status: 400 | 404 | 500; error: string }> {
  if (!isMesitaPlaceId(typeof placeId === "string" ? placeId : "")) {
    return { ok: false, status: 400, error: "place_id must be a Mesita place id" };
  }
  if (typeof kind !== "string" || !KINDS.includes(kind as (typeof KINDS)[number])) {
    return { ok: false, status: 400, error: "kind must be saved or viewed" };
  }
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) {
    return { ok: false, status: 400, error: "at must be the event's time" };
  }
  // A view is a place_events row (every open, MESITA-3422); a like is the
  // member's place_activity row, never a quiet one. Same hit the feed reads
  // (place_activity_history_by). Two members at one instant: the lowest id wins,
  // so the same row always names the same person.
  const { data, error } = kind === "viewed"
    ? await admin
      .from("place_events")
      .select("consumer_id")
      .eq("place_id", placeId)
      .eq("kind", "viewed")
      .eq("created_at", at)
      .order("consumer_id")
      .limit(1)
    : await admin
      .from("place_activity")
      .select("consumer_id")
      .eq("place_id", placeId)
      .eq("kind", "saved")
      .eq("quiet", false)
      .eq("created_at", at)
      .order("consumer_id")
      .limit(1);
  if (error) return { ok: false, status: 500, error: error.message };
  const id = (data?.[0] as { consumer_id?: string } | undefined)?.consumer_id;
  if (!id) return { ok: false, status: 404, error: "That person is gone" };
  return { ok: true, id };
}
