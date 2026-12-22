// consumer-activity-track's write (MESITA-5448): the signed-out view
// row, the member's place_activity upsert or delete, and the view's
// Enrich / Update / Update Reviews counts, once the index has checked the body.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { type ActivityKind } from "./place-activity.ts";
import { limitTake, type LimitSubject } from "../core/limits.ts";
import { isUuid } from "../places/place-id.ts";
import { applyPlaceRequest } from "../places/place-requests.ts";
import { runGooglePlaceUpdate } from "../places/admin-google-place-update.ts";
import { runReviewsUpdate } from "../places/reviews-update.ts";
import { runInBackground } from "../core/background.ts";
import { viewSource } from "../business/google-offer.ts";

export type ActivityBody = {
  kind?: string;
  place_id?: string;
  on?: boolean;
  quiet?: boolean;
  anonymous_id?: string;
  /** MESITA-7684: where the open came from, `google` or absent. */
  source?: string;
};

/** A reopen inside this is the same view (place_activity_to_events' rule for
 *  a member, MESITA-3219). */
const SAME_VIEW_MS = 30 * 60_000;

/** One saved / viewed event on a Mesita place. A signed-out caller reaches
 *  here only with `viewed`. */
export async function recordActivity(
  ctx: {
    admin: SupabaseClient;
    user: AuthedUser | null;
    testGuest: boolean;
    /** The signed-out caller's address and place, hashed (MESITA-6190); null when no address is known. */
    viewSubject?: LimitSubject | null;
  },
  input: { kind: ActivityKind; placeId: string; body: ActivityBody },
): Promise<Response> {
  const { admin, user, testGuest, viewSubject } = ctx;
  const { kind, placeId, body } = input;
  if (!user) {
    // The visitor's session id (MESITA-5524): Business Views tells one
    // visitor from another by it. A view without one still counts.
    const anonymousId = isUuid(body.anonymous_id) ? body.anonymous_id.toLowerCase() : null;
    if (anonymousId) {
      const { data: seen, error: seenError } = await admin
        .from("place_events")
        .select("id")
        .eq("anonymous_id", anonymousId)
        .eq("place_id", placeId)
        .gt("created_at", new Date(Date.now() - SAME_VIEW_MS).toISOString())
        .limit(1);
      if (seenError) return failWithRequestId("consumer-activity-track", "Couldn't record that. Try again.", seenError.message);
      if (seen && seen.length > 0) return json({ ok: true, kind, on: true, enriching: false });
    }
    // MESITA-6190: a signed-out view still counts (MESITA-5524), up to a
    // limit per address and place an hour; past it nothing is inserted and the
    // answer is the same, so a script learns nothing. A take that cannot be
    // asked lets the view through (an open door fails open).
    if (viewSubject) {
      const take = await limitTake(admin, "anonymous_views_per_address_place_hour", viewSubject);
      if (take.status === "refused") return json({ ok: true, kind, on: true, enriching: false });
      if (take.status === "failed") console.warn(`[consumer-activity-track] ${take.error}`);
    }
    const { error } = await admin
      .from("place_events")
      // `source` (MESITA-7684) is written here alone, on the insert: a
      // reopen inside 30 minutes is no new row, so the first source stays.
      .insert({ consumer_id: null, place_id: placeId, kind: "viewed", anonymous_id: anonymousId, source: viewSource(body.source) });
    if (error) {
      if (error.code === "23503") return json({ ok: false, error: "That place isn't available" }, 404);
      return failWithRequestId("consumer-activity-track", "Couldn't record that. Try again.", error.message);
    }
    return json({ ok: true, kind, on: true, enriching: false });
  }
  const consumerId = user.id;
  const on = kind === "viewed" ? true : body.on !== false;
  // The test guest (MESITA-4931): a view is not recorded; a save is quiet, so
  // only their own Saved list reads it.
  if (testGuest && kind === "viewed") return json({ ok: true, kind, on, enriching: false });
  const quiet = kind === "saved" && (testGuest || body.quiet === true);

  if (on) {
    const fail = (error: { code?: string; message: string }) => {
      // 23503: the place (or the consumer row) does not exist.
      if (error.code === "23503") return json({ ok: false, error: "That place isn't available" }, 404);
      return failWithRequestId("consumer-activity-track", "Couldn't record that. Try again.", error.message);
    };
    const now = new Date().toISOString();
    if (kind === "viewed") {
      // A reopen moves the view forward: the feed shows the latest look.
      const { error } = await admin.from("place_activity").upsert(
        { consumer_id: consumerId, place_id: placeId, kind, created_at: now, quiet },
        { onConflict: "consumer_id,place_id,kind" },
      );
      if (error) return fail(error);
    } else {
      // A like keeps its time (MESITA-6190): saving a liked place again never
      // bumps it to the top of Social. Insert if absent; then a quiet row
      // turned into a real tap becomes loud, now. A quiet backfill never
      // hides a like that already shows.
      const { error } = await admin.from("place_activity").upsert(
        { consumer_id: consumerId, place_id: placeId, kind, created_at: now, quiet },
        { onConflict: "consumer_id,place_id,kind", ignoreDuplicates: true },
      );
      if (error) return fail(error);
      if (!quiet) {
        const { error: loudError } = await admin
          .from("place_activity")
          .update({ quiet: false, created_at: now })
          .eq("consumer_id", consumerId)
          .eq("place_id", placeId)
          .eq("kind", kind)
          .eq("quiet", true);
        if (loudError) return fail(loudError);
      }
    }
  } else {
    const { error } = await admin
      .from("place_activity")
      .delete()
      .eq("consumer_id", consumerId)
      .eq("place_id", placeId)
      .eq("kind", kind);
    if (error) {
      return failWithRequestId("consumer-activity-track", "Couldn't record that. Try again.", error.message);
    }
  }

  let enriching = false;
  if (kind === "viewed") {
    const counted = await applyPlaceRequest(admin, {
      consumerId,
      placeId,
      callerName: "consumer-activity-track",
    });
    if (counted.ok) {
      enriching = counted.enriching;
      if (counted.updateDue) {
        runInBackground(
          runGooglePlaceUpdate(admin, placeId, { via: "consumer-activity-track" }).then((r) => {
            if (!r.ok) {
              console.error(
                `[consumer-activity-track] the view's Update did not run: ${r.error}`,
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
                `[consumer-activity-track] the view's Update Reviews did not run: ${r.error}`,
              );
            }
          }),
        );
      }
    } else {
      console.error(
        `[consumer-activity-track] the view did not count toward Enrich: ${counted.error}`,
      );
    }
  }

  return json(kind === "viewed" ? { ok: true, kind, on, enriching } : { ok: true, kind, on });
}
