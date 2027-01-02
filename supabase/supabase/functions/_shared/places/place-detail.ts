// consumer-place-get's read (MESITA-5448): the place row through the
// service role, only if a guest may see it (guestVisible, MESITA-6247), its tags, stats, request state,
// vouchers, cashback and Reserve switch, whether Upgrade is open (always,
// MESITA-6931), and the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { CAPABILITIES } from "../core/capabilities.ts";
import { type EFEnv, getOptionalAuthedUser } from "../core/auth.ts";
import { PLACE_PUBLIC_COLUMNS as PLACE_PROFILE_COLUMNS } from "./place-columns.ts";
import { withFamilyKeys } from "./place-family-keys.ts";
import { familyChips } from "./catalog-families.ts";
import { anonymousReviews } from "./anonymous-reviews.ts";
import { resolvePlaceTags } from "./tags.ts";
import { fetchPlaceProfileStats } from "../social/place-activity-stats.ts";
import {
  loadRequestThreshold,
  placeRequestState,
} from "./place-requests.ts";
import { voucherOffer } from "../wallet/vouchers.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { placeCashbackFor } from "../wallet/cashback.ts";
import { readReservable } from "../reservations/place-reservable.ts";
import { readPlaces } from "./place-read.ts";

// The Reviews tab's "Leave a review on Google" button (MESITA-2916) needs
// Google's place id: the write-review form takes no `?cid=`. This EF only;
// PLACE_PUBLIC_COLUMNS stays as it is.
const GOOGLE_REVIEW_FORM_COLUMN = ", google_place_id";

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** `can_upgrade` (MESITA-5694): may this viewer buy an Upgrade here? Always
 *  yes (MESITA-6931, Pato 2026-12-14): anyone may buy Premier for any
 *  place, claimed or not, signed in or not; owning a place never hides
 *  Upgrade. The field stays so the apps that read it keep working. */
export const PLACE_CAN_UPGRADE = true;

/** One place by id or slug, for the consumer detail page. */
export async function getPlaceDetail(
  ctx: { req: Request; env: EFEnv; admin: SupabaseClient; supabase: SupabaseClient },
  input: { column: "id" | "slug"; idOrSlug: string },
): Promise<Response> {
  const { req, env, admin, supabase } = ctx;
  const { column, idOrSlug } = input;

  // TWO ROUNDS, NOT SIX (MESITA-3029). The place screen waits on this read
  // before it paints, so the row, its tags, the caller, their request, the
  // threshold and the stats never wait on each other one by one (six rounds
  // took 1.46 s at the median, function_edge_logs, 2026-10-28). Round one asks what needs nothing: the row, the caller, the threshold.
  // Round two asks what needs the row's id.
  const [rowRes, { user }, threshold] = await Promise.all([
    readPlaces(admin, PLACE_PROFILE_COLUMNS + GOOGLE_REVIEW_FORM_COLUMN, { guestVisible: true })
      .eq(column, idOrSlug)
      .maybeSingle(),
    getOptionalAuthedUser(req, env),
    loadRequestThreshold(admin),
  ]);
  const { data, error } = rowRes;

  if (error) return json({ ok: false, error: error.message }, 500);
  if (!data) return json({ ok: false, error: "Place not found" }, 404);

  // via unknown: the nested-embed select widens `data` to supabase-js's
  // GenericStringError union, which doesn't overlap the row shape enough for a
  // direct assertion.
  const placeId = (data as unknown as { id: string }).id;

  // `name` is Google's name, copied from google_name (MESITA-6669).
  // family_keys (MESITA-679): stored Families, else Categories / Google.
  const row = withFamilyKeys(data as unknown as Record<string, unknown>);

  const [tags, profileStats, requested, money, reservable] = await Promise.all([
    // The place's tag slugs (places.tags) as ordered, labelled catalog
    // entries, so the detail renders chips without a second round-trip or a
    // client-side tag dictionary. Unknown slugs are dropped. Clients display
    // label_en (MESITA-963); label_es is dormant until a TMS.
    resolvePlaceTags(supabase, (data as { tags?: string[] | null }).tags),
    // Overview's Stats box (MESITA-2866): unique members who viewed / liked.
    // Counts only; best-effort, a failed read is 0.
    fetchPlaceProfileStats(admin, placeId),
    user
      ? admin
          .from("place_requests")
          .select("consumer_id")
          .eq("consumer_id", user.id)
          .eq("place_id", placeId)
          .maybeSingle()
          .then((mine) => !mine.error && mine.data != null)
      : Promise.resolve(false),
    // The Vouchers tab (MESITA-3299, MESITA-3303): the owner's
    // switches, what is for sale and why the rest is not, the catalog, and
    // the caller's credit here; never the account itself.
    voucherOffer(
      admin,
      { id: placeId, name: text(row.name), state: text(row.state), currency: text(row.currency) },
      user?.id ?? null,
      paymentsLivemode(),
    ),
    // Reserve (MESITA-3622): the switch on AND a number to call. The
    // Reservations phone stays out of the public payload; only the answer
    // rides it. A failed read leaves the tile to the client's own rule.
    readReservable(admin, placeId).then((r) => (r.error ? null : r.reservable)),
  ]);
  // MESITA-4702: the place screen's Offers tile shows the green "Pay · N%
  // Cashback" slide beside the blue Prepay one (placeCashbackFor).
  const cashback = money && typeof money === "object"
    ? await placeCashbackFor(admin, {
      placeId,
      consumerId: user?.id ?? null,
      livemode: paymentsLivemode(),
      loyaltyCards: (money as { loyalty_cards?: boolean }).loyalty_cards === true,
      who: "consumer-place-get",
    })
    : null;
  const request = placeRequestState({
    requestCount: Number(row.request_count) || 0,
    threshold,
    requested,
    contentState: row.content_state,
    enrichedAt: row.enriched_at,
  });
  const place = {
    ...row,
    google_reviews: anonymousReviews(row.google_reviews),
    ...request,
    profile_stats: profileStats,
    // Overview's Mesita Families box (MESITA-2924): the keys, named.
    families: familyChips(row.family_keys),
    money: money && typeof money === "object" ? { ...money, cashback } : money,
    reservable,
    can_upgrade: PLACE_CAN_UPGRADE,
    // For installed builds, which still read it (MESITA-8177).
    capabilities: CAPABILITIES,
  };

  return json({ ok: true, place, tags });
}
