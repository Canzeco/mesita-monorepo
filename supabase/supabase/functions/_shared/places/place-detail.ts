// consumer-place-get's read (MESITA-5448): the place row through the
// service role, only if a guest may see it (guestVisible, MESITA-6247), its tags, stats, request state,
// vouchers, cashback and Reserve switch, whether Upgrade is open (always,
// MESITA-6931), whether the place takes bids (`bids`, MESITA-6568) and its top bid bonus
// (`bid_pct`, MESITA-7659), and the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { readCapabilities } from "../core/capabilities.ts";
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
import { flagOn } from "../core/flags.ts";
import { bidTopPct } from "./bid-bonus.ts";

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

/** `bids` (MESITA-6568): does the place screen draw Bid Credits here? True
 *  only with the `bids` flag on AND place_settings.bids on. Flag off answers
 *  false without reading the place. A missing row or a failed read is false,
 *  as wallet_bid_open's coalesce(s.bids,false) reads it (fails closed). */
export async function placeTakesBids(admin: SupabaseClient, placeId: string): Promise<boolean> {
  try {
    if (!(await flagOn(admin, "bids"))) return false;
    const { data, error } = await admin
      .from("place_settings")
      .select("bids")
      .eq("place_id", placeId)
      .maybeSingle();
    if (error) {
      console.error("[place-detail] place_settings.bids read failed; Bid Credits hidden:", error.message);
      return false;
    }
    return (data as { bids?: unknown } | null)?.bids === true;
  } catch (e) {
    console.error("[place-detail] placeTakesBids threw; Bid Credits hidden:", errorMessage(e));
    return false;
  }
}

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

  const [tags, profileStats, requested, moneyRead, reservableRead, bidsRead, bidPct, caps] = await Promise.all([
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
    // Bid Credits (MESITA-6568): the `bids` flag and the place's own switch.
    placeTakesBids(admin, placeId),
    // The Bid Bonus button's percent (MESITA-7659): the bonus a bid starts at.
    bidTopPct(admin),
    // Admin console › Capabilities (MESITA-7700). A failed read is the defaults.
    readCapabilities(admin),
  ]);
  // A HIDDEN PRODUCT IS NOT ON THE PLACE (MESITA-7700): Reservations off, no
  // Reserve; Payments off, nothing for sale and no bid; Premier off, no tier
  // and no Claim offer. Nothing stored changes, and `place.capabilities` says
  // so, for a client to hide the tile rather than draw it Off.
  const money = caps.payments ? moneyRead : null;
  const reservable = caps.reservations ? reservableRead : false;
  const bids = caps.payments && bidsRead;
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
    ...(caps.reservations ? {} : { reservations_enabled: false }),
    ...(caps.premier ? {} : { boost_tier: 0 }),
    can_upgrade: caps.premier && PLACE_CAN_UPGRADE,
    capabilities: caps,
    bids,
    // Only where the place takes bids; absent draws no Bid Bonus button.
    ...(bids && bidPct !== null ? { bid_pct: bidPct } : {}),
  };

  return json({ ok: true, place, tags });
}
