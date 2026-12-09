// ADD A PLACE ON THE WEB (MESITA-6500): the phone app's calls, word for word
// (apps/mobile/src/features/place/api.ts and place-create.ts), sent with the
// guest's own session (sessionSupabase). The server prices everything; the
// web never sends an amount.

import type { SupabaseClient } from "@supabase/supabase-js";

import { EFError, invokeSignedEF } from "./_invoke";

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
): Promise<AddSuggestion[]> {
  const res = await invokeSignedEF<{ predictions?: RawRow[] }>(
    client,
    "consumer-places-suggest",
    {
      input,
      sessionToken,
      mode: "fast",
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

export type AddPricing = { paid: boolean; priceCents: number };

/** What adding costs now, or null when it can't be read. */
export async function addPricing(
  client: SupabaseClient,
): Promise<AddPricing | null> {
  try {
    const res = await invokeSignedEF<{ paid?: unknown; price_cents?: unknown }>(
      client,
      "consumer-place-create-get",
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

/** Charging off: the free create. A 402 says charging turned on. */
export async function createFree(
  client: SupabaseClient,
  googlePlaceId: string,
): Promise<{ kind: "opened"; id: string } | { kind: "paid" }> {
  try {
    const res = await invokeSignedEF<{ place: { id: string } }>(
      client,
      "consumer-place-create",
      { googlePlaceId },
    );
    return { kind: "opened", id: res.place.id };
  } catch (err) {
    if (
      err instanceof EFError &&
      (err.status === 402 || err.code === "payment_required")
    )
      return { kind: "paid" };
    throw err;
  }
}

export type StartAnswer =
  | { kind: "exists"; id: string; slug: string }
  | { kind: "checkout"; url: string }
  | { kind: "refused"; error: string | null };

/** Open Stripe Checkout for one new place (the place only). */
export async function startAdd(
  client: SupabaseClient,
  input: { googlePlaceId: string; name: string; returnUrl: string },
): Promise<StartAnswer> {
  try {
    const res = await invokeSignedEF<{
      exists?: boolean;
      place?: { id?: unknown; slug?: unknown };
      url?: unknown;
    }>(client, "consumer-place-create-start", {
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
  return invokeSignedEF<AddPayment>(client, "consumer-place-create-get", {
    row_id: rowId,
    ...(cancel ? { cancel: true } : {}),
  });
}

/** The phone app's second sign-in step: the server makes the guest's row. */
export function recordSignIn(
  client: SupabaseClient,
): Promise<{ onboarded: boolean }> {
  return invokeSignedEF<{ onboarded: boolean }>(
    client,
    "consumer-phone-signin",
    {},
  );
}
