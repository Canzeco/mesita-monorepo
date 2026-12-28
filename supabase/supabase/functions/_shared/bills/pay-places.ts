// THE PAY TAB'S LIST (MESITA-3457): the places a signed-in guest can pay at
// now. The union of places where they hold credit (any switch: credit is the
// place's debt, MESITA-3408), places where the bill can be paid outside
// (`outside_ok`, MESITA-3545: Cash Payments on at an active place) and places
// with offers (`offers_ok`). Credit places first, then by distance.
//
// MESITA-4986: an active Mesita place is listed too (`on_mesita`), with or
// without an offer. All places means every place, and a missing offer is 0%.
//
// No `card_ok` and no `card_min_cents` (the card places of MESITA-3457 went
// with MESITA-4708). A bill's card part is back behind the place's pay_cards
// (MESITA-6653, bill-card.ts), but this list does not say so.
//
// While fewer than OPEN_ALL_BELOW places take a bill paid outside, every one
// of them is listed, nearest first (the /autoplan gate d3a of 2026-11-08: an
// empty list in a young city reads as a broken tab); from OPEN_ALL_BELOW on,
// only those within NEAR_RADIUS_M. The guest's location is never stored and
// never logged.
//
// CHECKOUT (MESITA-5732): `checkout_ok` says Pay Bill is on at the place, by
// the rule service-bill-open opens a bill by (checkoutOk below). It is not
// `outside_ok`, which older clients still read. Pay Bill's list shows every
// place, the ones with checkout first (orderForDoor, MESITA-7257).
//
// THE SCORE (MESITA-6911, MESITA-7432): a door's page is ordered by its row of
// the feed table, Credits or Pay, after the guest's own places
// (orderForDoor; docs/discovery/lanes-and-feeds.md).
//
// The tunables live here, one file for the server side; the client's twins
// (the 3-decimal rounding, the 12-hour "Paid" line) live in PayPage.

import type { FeedParams } from "../discovery/discovery-feed-params.ts";
import { orderFeed } from "../discovery/feed-order.ts";
import type { PayBillOffBy } from "./pay-bill-refusals.ts";

/** Outside places listed past this many: only those within NEAR_RADIUS_M. */
export const OPEN_ALL_BELOW = 20;
/** The radius once the city has OPEN_ALL_BELOW outside places. */
export const NEAR_RADIUS_M = 2000;
/** The hard cap on one answer. High enough for every active place (All
 *  places is the whole catalog, MESITA-4986), still a cap. */
export const PAY_PLACES_LIMIT = 500;
/** How long a row says "Paid MX$330 · 14:02" and opens that proof. */
export const PAID_RECENT_HOURS = 12;
// The client rounds a location to 3 decimals (~110 m) before it asks.

export type Coords = { lat: number; lng: number };

/** CHECKOUT IS ON AT A PLACE (MESITA-5732): a waiter can open a bill there,
 *  so the guest's Pay button is true. One rule, service-bill-open's own: the
 *  place is active, has a Merchant account and nobody switched Pay Bill off. `offBy` is the bill-open
 *  gate's answer for the place's place_settings row (`payBillOffBy`: Mesita's
 *  `admin_pay_off`; the owner has no switch, MESITA-7661; no row reads on). `commerce`: the place's Merchant account
 *  is active (commerceActivePlaces, MESITA-7240). */
export function checkoutOk(active: boolean, offBy: PayBillOffBy | null, commerce: boolean): boolean {
  return active && commerce && offBy === null;
}

/** `{lat, lng}` from the body: both or neither. A malformed one is a 400
 *  `bad_location` naming the field; the client then asks without one. */
export function readLocation(
  b: Record<string, unknown>,
): { ok: true; coords: Coords | null } | { ok: false; field: "lat" | "lng" } {
  const has = (v: unknown) => v !== undefined && v !== null;
  if (!has(b.lat) && !has(b.lng)) return { ok: true, coords: null };
  const lat = b.lat, lng = b.lng;
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) return { ok: false, field: "lat" };
  if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) return { ok: false, field: "lng" };
  return { ok: true, coords: { lat, lng } };
}

/** Great-circle distance in metres, rounded. */
export function distanceM(a: Coords, b: Coords): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

export type PayPlaceInput = {
  place_id: string;
  name: string | null;
  /** The profile picture (profiles.profile_photo), the Wallet cards' round photo. */
  photo: string | null;
  /** The street address as the place reads it (profiles.address). */
  address: string | null;
  lat: number | null;
  lng: number | null;
  tier: number | null;
  mesita_pay: boolean;
  currency: string;
  /** Spendable now: Available minus held (wallet_balances.spendable_cents). */
  available_cents: number;
  pending_cents: number;
  /** Cash Payments is on, Mesita has not paused Pay Bill and the place is
   *  active: the guest can pay the bill outside (MESITA-3545;
   *  pay-places-read.ts). */
  outside_ok: boolean;
  /** MESITA-5732: Pay Bill is on here (checkoutOk): the list shows Pay. */
  checkout_ok: boolean;
  /** MESITA-4698: Loyalty Cards is On, so the place has offers (cashback,
   *  and vouchers where it sells them): Pay's Get Offers lists it. */
  offers_ok: boolean;
  /** MESITA-4986: an active Mesita place. Listed even with no credit, no
   *  outside pay and no offer, and not cut by the nearby radius. */
  on_mesita?: boolean;
  paid_recent: { payment_id: string; total_cents: number; paid_at: string } | null;
};

export type PayPlace = Omit<PayPlaceInput, "lat" | "lng" | "tier" | "mesita_pay"> & {
  marks: { tier: number | null; mesita_pay: boolean };
  distance_m: number | null;
  test_mode: boolean;
};

/** Which places the answer lists, in order. Pure: the EF reads the rows,
 *  this decides. `outsidePlaceCount` is how many places take a bill paid
 *  outside in this universe (the d3a switch). */
export function payPlaces(
  rows: PayPlaceInput[],
  opts: { at: Coords | null; outsidePlaceCount: number; testMode: boolean },
): PayPlace[] {
  const near = opts.outsidePlaceCount >= OPEN_ALL_BELOW;
  const out: Array<PayPlace & { credit: boolean }> = [];
  for (const r of rows) {
    const credit = r.available_cents > 0 || r.pending_cents > 0;
    if (!credit && !r.outside_ok && !r.offers_ok && !r.on_mesita) continue;
    const d = opts.at && r.lat !== null && r.lng !== null ? distanceM(opts.at, { lat: r.lat, lng: r.lng }) : null;
    // A place without the guest's credit (outside or offers): within the radius
    // once the city is big enough; with no location, only while every such
    // place is listed. An active Mesita place skips that cut (MESITA-4986).
    if (!credit && !r.on_mesita && near && (d === null || d > NEAR_RADIUS_M)) continue;
    out.push({
      place_id: r.place_id,
      name: r.name,
      photo: r.photo,
      address: r.address,
      marks: { tier: r.tier, mesita_pay: r.mesita_pay },
      distance_m: d,
      currency: r.currency,
      available_cents: r.available_cents,
      pending_cents: r.pending_cents,
      outside_ok: r.outside_ok,
      checkout_ok: r.checkout_ok,
      offers_ok: r.offers_ok,
      // Kept for the EF's Prepay flag (MESITA-5245): dropped here, every
      // place read as not on Mesita, so vouchers_on_sale was always false.
      on_mesita: r.on_mesita,
      test_mode: opts.testMode,
      paid_recent: r.paid_recent,
      credit,
    });
  }
  const nearest = (a: PayPlace, b: PayPlace) => {
    if (a.distance_m !== b.distance_m) {
      if (a.distance_m === null) return 1;
      if (b.distance_m === null) return -1;
      return a.distance_m - b.distance_m;
    }
    return (a.name ?? "").localeCompare(b.name ?? "");
  };
  // The cap keeps every credit place (credit first, then nearest), and the
  // kept list reads nearest first (MESITA-3536: the list shows no credit,
  // so credit-first read as random).
  out.sort((a, b) => (a.credit !== b.credit ? (a.credit ? -1 : 1) : nearest(a, b)));
  return out.slice(0, PAY_PLACES_LIMIT).map(({ credit: _credit, ...p }) => p).sort(nearest);
}

// ── One batch per request (MESITA-5312) ────────────────────────────────────
//
// Pato, 2026-11-30: "when i load or open the buy credits page or pay page i
// feel that you are actually loading all the instances and that is wrong".
// With a `door` the answer is ONE page of the door's order, its lane's Batch
// size long; the list asks for the next page as its foot comes into view.

/** The page that asked: Pay Bill (lane `pay`) or Buy Credits (lane `credits`). */
export type PayDoor = "pay" | "credits";

/** `door` from the body: absent is the old whole answer (older phone builds
 *  and the phone's in-list search read every place). */
export function readDoor(b: Record<string, unknown>): PayDoor | null {
  return b.door === "pay" || b.door === "credits" ? b.door : null;
}

/** `offset` from the body: a whole number from 0, anything else 0. */
export function readOffset(b: Record<string, unknown>): number {
  const n = b.offset;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** `q` from the body (MESITA-5323): the phone's in-list search, trimmed and
 *  lower-cased; under 2 characters (or absent) is no search. */
export function readQuery(b: Record<string, unknown>): string | null {
  const q = typeof b.q === "string" ? b.q.trim().toLowerCase().slice(0, 100) : "";
  return q.length >= 2 ? q : null;
}

/** The places whose name contains `q` (case-insensitive); every place with none. */
export function matchingName<T extends { name: string | null }>(list: T[], q: string | null): T[] {
  return q ? list.filter((p) => (p.name ?? "").toLowerCase().includes(q)) : list;
}

/** A place's two scores on a door: as a regular place, and in a Premier slot. */
export type DoorScore = { regular: number; slot: number; premier: boolean };

/** THE DOOR'S ORDER (MESITA-5207, MESITA-6911, MESITA-7432). The guest's own
 *  places first, in the list's own order, nearest and then by name: no score,
 *  no Premier slot and no shuffle (Pato, 2026-12-28, MESITA-8099: "tus lugares
 *  primero"). Then the rest; on Pay Bill, the ones that cannot take a bill
 *  last (MESITA-7257). Each group of the rest is ordered by the door's row
 *  like every other feed (`orderFeed`): the score, the Premier slots, the
 *  shuffle. A place with no score reads 0; ties keep the list's own order.
 *  `own` is guest_own_places' answer; a place with the guest's credit is
 *  theirs even when that read failed. */
export function orderForDoor(
  list: PayPlace[],
  scores: ReadonlyMap<string, DoorScore>,
  door: PayDoor,
  row: FeedParams,
  seed: number,
  own: ReadonlySet<string>,
): PayPlace[] {
  const isOwn = (p: PayPlace) => own.has(p.place_id) || p.available_cents > 0 || p.pending_cents > 0;
  const rest = list.filter((p) => !isOwn(p));
  const ordered = [true, false].flatMap((first) => {
    const group = rest.filter((p) => (door !== "pay" || p.checkout_ok) === first);
    const by = (key: "regular" | "slot") =>
      [...group].sort((a, b) => (scores.get(b.place_id)?.[key] ?? 0) - (scores.get(a.place_id)?.[key] ?? 0)).map((p) => p.place_id);
    const { order } = orderFeed({
      feed: door,
      row,
      regular: by("regular"),
      slotted: by("slot"),
      premier: new Set(group.filter((p) => scores.get(p.place_id)?.premier).map((p) => p.place_id)),
      seed,
    });
    const byId = new Map(group.map((p) => [p.place_id, p]));
    return order.map((id) => byId.get(id)!);
  });
  return [...list.filter(isOwn), ...ordered];
}

/** One page: `batch` places from `offset`, and where the next page starts
 *  (null at the end). */
export function pageOf<T>(list: T[], offset: number, batch: number): { page: T[]; next_offset: number | null } {
  const page = list.slice(offset, offset + batch);
  const end = offset + page.length;
  return { page, next_offset: end < list.length ? end : null };
}
