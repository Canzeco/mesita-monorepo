// Commerce › Google (MESITA-7684): the words of the Offer a place posts on
// its Google Business Profile, and how many times its Mesita page was opened
// from Google. docs/business-app/google.md.
//
// ONE COMPOSER. offerText writes the title and the details in each language
// from the vouchers that are On; the Business page prints them and nothing
// else writes those words. Google's Offer title holds 58 characters.
// THE COUNT is place_events rows whose `source` is `google`: a signed-out open
// of mesita.ai/place/<id>?utm_source=google (consumer-activity-track). It is a
// count Mesita cannot verify: the address is public.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyLabel } from "../core/money-label.ts";

/** Google's limit on an Offer's title. */
export const GOOGLE_TITLE_MAX = 58;
/** The days an Offer runs before it is posted again. */
export const GOOGLE_OFFER_DAYS = 90;
/** The window of the opens count. */
export const GOOGLE_OPENS_DAYS = 30;
/** The tag on every link Mesita hands out for Google. */
export const GOOGLE_SOURCE = "google";

export const OFFER_LANGS = ["en", "es-MX"] as const;
export type OfferLang = (typeof OFFER_LANGS)[number];
export type OfferVoucher = { price_cents: number; credit_cents: number };
export type OfferText = { title: string; details: string };

/** A view's `source`, read from a request body: `google` or nothing. */
export function viewSource(raw: unknown): typeof GOOGLE_SOURCE | null {
  return raw === GOOGLE_SOURCE ? GOOGLE_SOURCE : null;
}

const percent = (v: OfferVoucher) => Math.round(((v.credit_cents - v.price_cents) * 100) / v.price_cents);

/** The Offer's words in one language, from the vouchers that are On (pass
 *  null for one that is Off); null when none is On or a price is not positive. */
export function offerText(on: { small: OfferVoucher | null; medium?: OfferVoucher | null; big: OfferVoucher | null }, lang: OfferLang, currency: string): OfferText | null {
  // The larger voucher first: it carries the larger bonus. Medium sits
  // between the two (MESITA-8092); every voucher that is On is named.
  const list = [on.big, on.medium ?? null, on.small].filter((v): v is OfferVoucher => v !== null && v.price_cents > 0 && v.credit_cents > v.price_cents);
  if (list.length === 0) return null;
  const pct = Math.max(...list.map(percent));
  const pair = (v: OfferVoucher) => ({ pays: moneyLabel(v.price_cents, currency), gets: moneyLabel(v.credit_cents, currency) });
  const [first, ...more] = list.map(pair);
  if (lang === "es-MX") {
    return {
      title: `${pct}% extra al pagar por adelantado`,
      details: [
        `Paga ${first.pays} por adelantado y recibe ${first.gets} para consumir aquí.`,
        ...more.map((v) => `O paga ${v.pays} y recibe ${v.gets}.`),
        "Se compra en Mesita en un minuto. El crédito nunca vence.",
      ].join(" "),
    };
  }
  return {
    title: `${pct}% extra when you prepay`,
    details: [
      `Prepay ${first.pays} and get ${first.gets} to spend here.`,
      ...more.map((v) => `Or prepay ${v.pays} and get ${v.gets}.`),
      "Buy it on Mesita in a minute. The credit never expires.",
    ].join(" "),
  };
}

/** The place's page on mesita.ai, tagged so its opens are counted. */
export function googleOfferLink(placeId: string): string {
  return `https://mesita.ai/place/${encodeURIComponent(placeId)}?utm_source=${GOOGLE_SOURCE}`;
}

/** Opens of the place's page that came tagged from Google, last 30 days;
 *  null when the count could not be read (never a false 0). */
export async function readGoogleOpens(admin: SupabaseClient, placeId: string, now: Date = new Date()): Promise<number | null> {
  const since = new Date(now.getTime() - GOOGLE_OPENS_DAYS * 86_400_000).toISOString();
  const { count, error } = await admin
    .from("place_events")
    .select("id", { count: "exact", head: true })
    .eq("place_id", placeId)
    .eq("kind", "viewed")
    .eq("source", GOOGLE_SOURCE)
    .gt("created_at", since);
  if (error) {
    console.error(`[business-payments-get] google opens: ${error.message}`);
    return null;
  }
  return count ?? 0;
}

/** What Commerce › Google reads (business-payments-get's `google`). `texts`
 *  is null when no voucher is On. */
export type GoogleOfferView = {
  texts: Record<OfferLang, OfferText> | null;
  link: string;
  google_place_id: string | null;
  days: number;
  opens_30d: number | null;
};

export function googleOfferView(input: {
  placeId: string;
  googlePlaceId: unknown;
  currency: string;
  small: OfferVoucher | null;
  medium?: OfferVoucher | null;
  big: OfferVoucher | null;
  opens: number | null;
}): GoogleOfferView {
  const on = { small: input.small, medium: input.medium ?? null, big: input.big };
  const en = offerText(on, "en", input.currency);
  const es = offerText(on, "es-MX", input.currency);
  return {
    texts: en && es ? { en, "es-MX": es } : null,
    link: googleOfferLink(input.placeId),
    google_place_id: typeof input.googlePlaceId === "string" && input.googlePlaceId.trim() ? input.googlePlaceId.trim() : null,
    days: GOOGLE_OFFER_DAYS,
    opens_30d: input.opens,
  };
}
