// consumer-web-track-activity's write (MESITA-5448): the signed-out view
// row, the member's place_activity upsert or delete, and the view's
// Enrich / Update / Update Reviews counts, once the index has checked the body.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser, EFEnv } from "../core/auth.ts";
import { type ActivityKind, eventPoint } from "./place-activity.ts";
import { applyPlaceRequest } from "../places/place-requests.ts";
import { runGooglePlaceUpdate } from "../places/admin-google-place-update.ts";
import { runReviewsUpdate } from "../places/reviews-update.ts";
import { runInBackground } from "../core/background.ts";

export type ActivityBody = {
  kind?: string;
  place_id?: string;
  on?: boolean;
  quiet?: boolean;
  lat?: number;
  lng?: number;
};

/** One saved / viewed event on a Mesita place. A signed-out caller reaches
 *  here only with `viewed`. */
export async function recordActivity(
  ctx: { env: EFEnv; admin: SupabaseClient; user: AuthedUser | null; testGuest: boolean },
  input: { kind: ActivityKind; placeId: string; body: ActivityBody },
): Promise<Response> {
  const { env, admin, user, testGuest } = ctx;
  const { kind, placeId, body } = input;
  if (!user) {
    const { error } = await admin
      .from("place_events")
      .insert({ consumer_id: null, place_id: placeId, kind: "viewed" });
    if (error) {
      const status = error.code === "23503" ? 404 : 500;
      return json({ ok: false, error: `anonymous_view: ${error.message}` }, status);
    }
    return json({ ok: true, kind, on: true, enriching: false });
  }
  const consumerId = user.id;
  const on = kind === "viewed" ? true : body.on !== false;
  // The test guest (MESITA-4931): a view is not recorded; a save is quiet, so
  // only their own Saved list reads it.
  if (testGuest && kind === "viewed") return json({ ok: true, kind, on, enriching: false });
  const quiet = kind === "saved" && (testGuest || body.quiet === true);
  const point = eventPoint(body.lat, body.lng);

  if (on) {
    const { error } = await admin.from("place_activity").upsert(
      {
        consumer_id: consumerId,
        place_id: placeId,
        kind,
        created_at: new Date().toISOString(),
        quiet,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
      },
      { onConflict: "consumer_id,place_id,kind" },
    );
    if (error) {
      // 23503: the place (or the consumer row) does not exist.
      const status = error.code === "23503" ? 404 : 500;
      return json({ ok: false, error: `activity_upsert: ${error.message}` }, status);
    }
  } else {
    const { error } = await admin
      .from("place_activity")
      .delete()
      .eq("consumer_id", consumerId)
      .eq("place_id", placeId)
      .eq("kind", kind);
    if (error) {
      return json({ ok: false, error: `activity_delete: ${error.message}` }, 500);
    }
  }

  let enriching = false;
  if (kind === "viewed") {
    const counted = await applyPlaceRequest(admin, {
      consumerId,
      placeId,
      callerName: "consumer-web-track-activity",
    });
    if (counted.ok) {
      enriching = counted.enriching;
      if (counted.updateDue) {
        runInBackground(
          runGooglePlaceUpdate(admin, placeId, { supabaseUrl: env.url }).then((r) => {
            if (!r.ok) {
              console.error(
                `[consumer-web-track-activity] the view's Update did not run: ${r.error}`,
              );
            }
          }),
        );
      }
      // Update Reviews every N views (MESITA-3159), rarer than Google's.
      if (counted.reviewsUpdateDue) {
        runInBackground(
          runReviewsUpdate(admin, placeId).then((r) => {
            if (!r.ok) {
              console.error(
                `[consumer-web-track-activity] the view's Update Reviews did not run: ${r.error}`,
              );
            }
          }),
        );
      }
    } else {
      console.error(
        `[consumer-web-track-activity] the view did not count toward Enrich: ${counted.error}`,
      );
    }
  }

  return json(kind === "viewed" ? { ok: true, kind, on, enriching } : { ok: true, kind, on });
}
