// ADD A PLACE ON THE WEB, NO SIGN-IN (MESITA-6612, Pato 2026-12-10: "No
// ocupas reclamar el negocio para agregarlo… simplemente ponle aquí el
// checkout"): find the place through consumer-places-suggest, sent past the
// anonymous gate (MESITA-6635: the gate answers it empty for Search), then the two
// anonymous doors, consumer-place-create-anonymous-get (the price, and the
// payment back from Stripe) and consumer-place-create-anonymous-start (Stripe
// Checkout for the place only). Sent with the publishable key; no session is
// kept. The server prices everything; the web never sends an amount.

import type { SupabaseClient } from "@supabase/supabase-js";

import { invokeAddEF } from "./_invoke";

export type AddSuggestion = {
  placeId: string;
  mainText: string;
  secondaryText: string | null;
  /** On Mesita already: its id and slug (the suggest lane's mesitaId). */
  mesita: { id: string; slug: string } | null;
};

type RawRow = {
  placeId?: unknown;
  mainText?: unknown;
  secondaryText?: unknown;
  kind?: unknown;
  mesitaId?: unknown;
  mesitaSlug?: unknown;
};

const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null;

/** Google places to add, leaning to the map's point. Cities are left out. */
export async function suggestToAdd(
  client: SupabaseClient,
  input: string,
  sessionToken: string,
  near: { lat: number; lng: number } | null,
  /** fast = autocomplete; deep = autocomplete plus text search, overlaps
   *  dropped (the EF's own modes; /create asks deep after a pause, 6745). */
  mode: "fast" | "deep" = "fast",
): Promise<AddSuggestion[]> {
  const res = await invokeAddEF<{ predictions?: RawRow[] }>(
    client,
    "consumer-places-suggest",
    {
      input,
      sessionToken,
      mode,
      ...(near ? { lat: near.lat, lng: near.lng } : {}),
    },
  );
  return (res.predictions ?? []).flatMap((r) => {
    const placeId = str(r.placeId);
    const mainText = str(r.mainText);
    if (!placeId || !mainText || r.kind === "location") return [];
    const id = str(r.mesitaId);
    return [
      {
        placeId,
        mainText,
        secondaryText: str(r.secondaryText),
        mesita: id ? { id, slug: str(r.mesitaSlug) ?? "" } : null,
      },
    ];
  });
}

/** The place as the map's listing shows it, read once and never stored
 *  (MESITA-6723; the app's previewGooglePlace, the same lane). */
export type AddPreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  photoAuthor: string | null;
};

export async function previewToAdd(
  client: SupabaseClient,
  placeId: string,
): Promise<AddPreview | null> {
  try {
    const res = await invokeAddEF<{ preview?: Record<string, unknown> }>(
      client,
      "consumer-places-suggest",
      { previewPlaceId: placeId },
    );
    const p = res.preview;
    if (!p) return null;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      name: str(p.name) ?? "",
      address: str(p.address),
      category: str(p.category),
      rating: num(p.rating),
      reviewCount: num(p.reviewCount),
      photoUrl: str(p.photoUrl),
      photoAuthor: str(p.photoAuthor),
    };
  } catch {
    return null;
  }
}

export type AddPricing = { paid: boolean; priceCents: number };

/** What adding costs now, or null when it can't be read. */
export async function addPricing(
  client: SupabaseClient,
): Promise<AddPricing | null> {
  try {
    const res = await invokeAddEF<{ paid?: unknown; price_cents?: unknown }>(
      client,
      "consumer-place-create-anonymous-get",
      {},
    );
    const cents = res.price_cents;
    if (
      typeof res.paid !== "boolean" ||
      typeof cents !== "number" ||
      !(cents > 0)
    )
      return null;
    return { paid: res.paid, priceCents: cents };
  } catch {
    return null;
  }
}

export type StartAnswer =
  | { kind: "exists"; id: string; slug: string }
  | { kind: "checkout"; url: string }
  | { kind: "free" }
  | { kind: "refused"; error: string | null };

/** Open Stripe Checkout for one new place (the place only). */
export async function startAdd(
  client: SupabaseClient,
  input: { googlePlaceId: string; name: string; returnUrl: string },
): Promise<StartAnswer> {
  try {
    const res = await invokeAddEF<{
      exists?: boolean;
      place?: { id?: unknown; slug?: unknown };
      url?: unknown;
    }>(client, "consumer-place-create-anonymous-start", {
      google_place_id: input.googlePlaceId,
      name: input.name,
      return_url: input.returnUrl,
    });
    if (res.exists === true && typeof res.place?.id === "string") {
      return {
        kind: "exists",
        id: res.place.id,
        slug: str(res.place.slug) ?? "",
      };
    }
    if (typeof res.url === "string" && res.url.startsWith("https://"))
      return { kind: "checkout", url: res.url };
    return { kind: "refused", error: null };
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      (err as { code?: unknown }).code === "free_mode"
    )
      return { kind: "free" };
    return {
      kind: "refused",
      error: err instanceof Error ? err.message : null,
    };
  }
}

export type AddPayment = {
  status:
    | "open"
    | "paid"
    | "creating"
    | "created"
    | "refund_pending"
    | "refunded"
    | "expired"
    | "disputed";
  name: string | null;
  place: { id: string; slug: string } | null;
};

/** One payment's state, back from Stripe. `cancel` ends an unpaid Checkout. */
export function addPayment(
  client: SupabaseClient,
  rowId: string,
  cancel = false,
): Promise<AddPayment> {
  return invokeAddEF<AddPayment>(
    client,
    "consumer-place-create-anonymous-get",
    {
      row_id: rowId,
      ...(cancel ? { cancel: true } : {}),
    },
  );
}
