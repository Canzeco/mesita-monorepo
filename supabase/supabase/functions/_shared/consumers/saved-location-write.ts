// consumer-web-save-location's work past the door and the body read
// (MESITA-5448): upsert or remove one of the guest's saved pins. The one
// writer of saved_locations.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import {
  fromWire,
  SAVED_LOCATION_COLUMNS,
  SAVED_LOCATIONS_MAX,
  type SavedLocationRow,
  toWire,
} from "./saved-locations.ts";

export type SaveLocationBody = { op?: string; location?: unknown; front?: boolean; id?: unknown };

/** One pin write under `consumerId` (the JWT's user id, never a body field). */
export async function saveLocation(
  ctx: { admin: SupabaseClient; consumerId: string },
  body: SaveLocationBody,
): Promise<Response> {
  const { admin, consumerId } = ctx;

  if (body.op === "remove") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return json({ ok: false, error: "id is required" }, 400);
    const { error } = await admin
      .from("saved_locations")
      .delete()
      .eq("consumer_id", consumerId)
      .eq("id", id);
    if (error) {
      return json({ ok: false, error: `saved_locations_delete: ${error.message}` }, 500);
    }
    return json({ ok: true });
  }

  if (body.op !== "upsert") {
    return json({ ok: false, error: "op must be upsert or remove" }, 400);
  }
  const parsed = fromWire(body.location);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400);
  const row = parsed.row;

  const { data: existing, error: readError } = await admin
    .from("saved_locations")
    .select("id")
    .eq("consumer_id", consumerId);
  if (readError) {
    return json({ ok: false, error: `saved_locations_read: ${readError.message}` }, 500);
  }
  const ids = new Set((existing ?? []).map((r: { id: string }) => r.id));
  const isNew = !ids.has(row.id);
  if (isNew && ids.size >= SAVED_LOCATIONS_MAX) {
    return json(
      { ok: false, code: "full", error: `at most ${SAVED_LOCATIONS_MAX} saved locations` },
      409,
    );
  }

  const now = new Date().toISOString();
  const write = {
    ...row,
    consumer_id: consumerId,
    location_kind: "point",
    updated_at: now,
    ...(isNew || body.front === true ? { ordered_at: now } : {}),
  };
  const { data, error } = await admin
    .from("saved_locations")
    .upsert(write, { onConflict: "consumer_id,id" })
    .select(SAVED_LOCATION_COLUMNS)
    .single();
  if (error) {
    // 23503: the consumer row does not exist (a deleted account).
    const status = error.code === "23503" ? 404 : 500;
    return json({ ok: false, error: `saved_locations_upsert: ${error.message}` }, status);
  }
  return json({ ok: true, location: toWire(data as SavedLocationRow) });
}
