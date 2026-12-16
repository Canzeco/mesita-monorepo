// Is this listing the same branch as this place? One rule for every outside
// source (MESITA-7107): Foursquare's candidates (enrich/foursquare-places.ts)
// and Google's, when an ID changes (google-ids.ts). Name, coordinates and
// street number must agree; a phone, when both sides have one, must too. Pure.

import { haversineKm } from "../core/geo.ts";

/** A candidate further than this is another branch. */
export const SAME_PLACE_KM = 0.15;

export type PlaceFacts = {
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  phone?: string | null;
};

export type ListingFacts = {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  phone?: string | null;
};

export const NAME_STOP = new Set(["the", "a", "an", "de", "del", "la", "el", "los", "las", "y", "and"]);

export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0 && !NAME_STOP.has(token));
}

function namesAgree(left: string, right: string): boolean {
  const a = nameTokens(left);
  const b = nameTokens(right);
  if (a.length === 0 || b.length === 0) return false;
  const setA = new Set(a);
  const setB = new Set(b);
  const shared = a.filter((token) => setB.has(token)).length;
  const smaller = Math.min(setA.size, setB.size);
  if (smaller > 0 && shared === smaller) return true;
  const union = new Set([...a, ...b]).size;
  return union > 0 && shared / union >= 0.6;
}

/** The first street number in an address. A 5-digit number is a postal
 *  code, never a street number (MESITA-4557: "64700 Monterrey" read as
 *  64700 ≠ 221 rejected Taquería Orinoco TEC). */
function streetNumber(address: string | null): string | null {
  for (const m of address?.matchAll(/\b(\d+[a-zA-Z]?)\b/g) ?? []) {
    if (/^\d{5,}$/.test(m[1])) continue;
    return m[1].toLowerCase();
  }
  return null;
}

/** The last ten digits: "+52 81 8123 4567" and "81 8123 4567" are one line. */
function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

/** One candidate's verdict; `same` only when every fact both sides have agrees. */
export function samePlace(place: PlaceFacts, c: ListingFacts): { same: boolean; km: number | null; verdict: string } {
  const no = (km: number | null, verdict: string) => ({ same: false, km, verdict });
  if (c.lat === null || c.lng === null) return no(null, "no coordinates");
  const km = haversineKm(place.lat, place.lng, c.lat, c.lng);
  if (!namesAgree(place.name, c.name)) return no(km, "name differs");
  if (!Number.isFinite(km) || km > SAME_PLACE_KM) return no(km, `too far for the rule (${Math.round(km * 1000)} m)`);
  const a = streetNumber(place.address);
  const b = streetNumber(c.address);
  if (a && b && a !== b) return no(km, `street number ${b} ≠ ${a}`);
  const p = phoneKey(place.phone);
  const q = phoneKey(c.phone);
  if (p && q && p !== q) return no(km, "phone differs");
  return { same: true, km, verdict: "passes the rule" };
}

/** The street line before the first comma, and the number that ends it:
 *  "C. 5 de Mayo 20, Centro" is 20, never the street's own 5. */
function door(address: string | null): { line: string; number: string } | null {
  const line = nameTokens((address ?? "").split(",")[0]).join(" ");
  const number = /(?:^|\s)(\d{1,4}[a-z]?)$/.exec(line)?.[1];
  return number ? { line, number } : null;
}

/**
 * The rule before a place takes another Google ID unattended (MESITA-7107): a
 * missing fact is not agreement here. Beyond samePlace, two of the name, the
 * street line with its number and the phone must be known on both sides and
 * equal. Pure.
 */
export function surelySamePlace(place: PlaceFacts, c: ListingFacts): boolean {
  if (!samePlace(place, c).same) return false;
  const a = door(place.address);
  const b = door(c.address);
  if (a && b && a.number !== b.number) return false;
  const words = (name: string) => [...new Set(nameTokens(name))].sort().join(" ");
  const phone = phoneKey(place.phone);
  const equal = [
    words(place.name) === words(c.name),
    a !== null && b !== null && a.line === b.line,
    phone !== null && phone === phoneKey(c.phone),
  ];
  return equal.filter(Boolean).length >= 2;
}
