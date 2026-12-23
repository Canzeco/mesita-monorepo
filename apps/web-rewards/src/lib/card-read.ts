import type { Card, CardAnswer } from "./card";
import { callEF, type EfAnswer } from "./ef";
import type { ServerSupabase } from "./supabase/server";

/** Server only: this place's card for whoever is asking. A session the server
 *  no longer takes reads as signed out, never as an error: the guest signs in
 *  again on the same page. */
export async function readCard(supabase: ServerSupabase, placeId: string): Promise<CardAnswer> {
  const { data } = await supabase.auth.getClaims();
  let signedIn = Boolean(data?.claims);
  let r: EfAnswer = await callEF(signedIn ? supabase : null, "consumer-reward-card-get", { place_id: placeId });
  if (signedIn && !r.ok && r.status === 401) {
    signedIn = false;
    r = await callEF(null, "consumer-reward-card-get", { place_id: placeId });
  }
  if (r.ok) return { read: { kind: "card", card: r.data as unknown as Card }, signedIn };
  // 404 not_available and no_card read the same to a guest: no card here.
  return { read: { kind: r.status === 404 ? "none" : "failed" }, signedIn };
}
