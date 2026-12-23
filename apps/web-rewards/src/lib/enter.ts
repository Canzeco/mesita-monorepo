import { callEF } from "./ef";
import type { ServerSupabase } from "./supabase/server";

export type Missing = "first_name" | "birth_year";

/**
 * joined  the guest holds the card
 * ask     the card needs these first
 * closed  this Mesita account was deleted
 * none    the place has no card now
 * failed  nothing was saved, or no answer came: asking again is safe
 */
export type Entered = { outcome: "joined" | "closed" | "none" | "failed" } | { outcome: "ask"; missing: Missing[] };

export const isMissing = (v: unknown): v is Missing => v === "first_name" || v === "birth_year";

/** Server only: join this place's card. */
export async function join(supabase: ServerSupabase, placeId: string): Promise<Entered> {
  const r = await callEF(supabase, "consumer-reward-join", { place_id: placeId });
  if (r.ok) return { outcome: "joined" };
  if (r.code === "profile_needed") {
    const missing = Array.isArray(r.data?.missing) ? r.data.missing.filter(isMissing) : [];
    return missing.length ? { outcome: "ask", missing } : { outcome: "failed" };
  }
  return { outcome: r.status === 404 ? "none" : "failed" };
}

/** Server only: every way in ends here. consumer-phone-signin first, always:
 *  it makes the guest's row, without which nothing can be saved or joined
 *  (its name is older than its job). */
export async function enter(supabase: ServerSupabase, placeId: string): Promise<Entered> {
  const r = await callEF(supabase, "consumer-phone-signin", {});
  if (!r.ok) {
    if (r.code !== "account_deleted") return { outcome: "failed" };
    await supabase.auth.signOut({ scope: "local" });
    return { outcome: "closed" };
  }
  return join(supabase, placeId);
}
