// business-web-get-place's Profile Stats scores (MESITA-5448): read only for
// Mesita staff, a failed read is null.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { Timer } from "../core/timing.ts";
import { loadPlaceScores } from "./place-scores.ts";

/** Who gets the Profile Stats card's scores (MESITA-5466): Mesita staff only,
 *  the one caller whose screen (Admin › ScoresCard) draws them. Change this
 *  one line if an owner-facing card ever needs them. */
function seesScores(role: string): boolean {
  return role === "superadmin";
}

/** The place's scores when `role` sees them, else null; marks "scores" on the timer. */
export function readStaffScores(admin: SupabaseClient, placeId: string, role: string, timer: Timer) {
  return seesScores(role)
    ? loadPlaceScores(admin, placeId)
      .catch((err) => {
        console.error("[business-web-get-place] scores:", err);
        return null;
      })
      .then((s) => {
        timer.mark("scores");
        return s;
      })
    : Promise.resolve(null);
}
