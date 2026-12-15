// ADD A PLACE ON THE WEB, NO SIGN-IN (MESITA-6612, Pato 2026-12-10: "No
// ocupas reclamar el negocio para agregarlo… simplemente ponle aquí el
// checkout"): find the place through consumer-places-suggest, sent past the
// anonymous gate (MESITA-6635: the gate answers it empty for Search), then the two
// anonymous doors, consumer-place-create-anonymous-get (the price, and the
// payment back from Stripe) and consumer-place-create-anonymous-start (Stripe
// Checkout for the place, alone or + Premier, MESITA-6756, with a referral
// code on either, MESITA-6759). Sent with the publishable key; no session is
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

/** A non-empty string, or null. */
export const str = (v: unknown): string | null =>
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

/** One way to pay (MESITA-6756): the place alone (plan 0) or + a year of
 *  Premier (1; 2, Max, is not sold). The server prices every part. */
export type AddOption = {
  plan: 0 | 1 | 2;
  totalCents: number;
  planCents: number;
  renews: boolean;
  recommended: boolean;
};

export type AddPricing = {
  paid: boolean;
  priceCents: number;
  options: AddOption[];
  /** Referral codes are on: the checkout shows the code field (MESITA-6759). */
  codesOn: boolean;
};

const optionOf = (raw: unknown): AddOption | null => {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const plan = o.plan;
  if (plan !== 0 && plan !== 1 && plan !== 2) return null;
  if (typeof o.total_cents !== "number" || !(o.total_cents > 0)) return null;
  return {
    plan,
    totalCents: o.total_cents,
    planCents: typeof o.plan_cents === "number" ? o.plan_cents : 0,
    renews: o.renews === true,
    recommended: o.recommended === true,
  };
};

/** What adding costs now, or null when it can't be read. */
export async function addPricing(
  client: SupabaseClient,
): Promise<AddPricing | null> {
  try {
    const res = await invokeAddEF<{ paid?: unknown; price_cents?: unknown; options?: unknown; partner_codes?: unknown }>(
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
    const options = Array.isArray(res.options)
      ? res.options.map(optionOf).filter((o): o is AddOption => o !== null)
      : [];
    return { paid: res.paid, priceCents: cents, options, codesOn: res.partner_codes === true };
  } catch {
    return null;
  }
}

/** A sentence the server wrote in both languages. */
export type Sentence = { en: string | null; es: string | null };

/** `{ en, es }` read off a server value, or null when it is no object. */
export const sentenceOf = (v: unknown): Sentence | null => {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  return { en: str(m.en), es: str(m.es) };
};

/** The sentence a refused call carries in its body's `message`. */
export const errorSentence = (err: unknown): Sentence | null =>
  sentenceOf((err as { body?: { message?: unknown } | null })?.body?.message);

/** A referral code that works: as stored, its percent, and what each list
 *  total costs with it. */
export type AddCode = { code: string; percent: number; prices: Record<number, number> };

export type CodeAnswer = { kind: "ok"; code: AddCode } | { kind: "refused"; message: Sentence | null };

/** Read a code check's answer: `ok` only when the server stored the code,
 *  gave its percent and priced every list total asked. */
export function codeAnswerOf(
  res: { partner_code?: unknown; discount_percent?: unknown; prices?: unknown },
  listCents: number[],
): CodeAnswer {
  const stored = str(res.partner_code);
  const prices: Record<number, number> = {};
  for (const p of Array.isArray(res.prices) ? (res.prices as Record<string, unknown>[]) : []) {
    if (typeof p?.list_cents === "number" && typeof p.charge_cents === "number") prices[p.list_cents] = p.charge_cents;
  }
  if (!stored || typeof res.discount_percent !== "number" || listCents.some((c) => prices[c] === undefined)) {
    return { kind: "refused", message: null };
  }
  return { kind: "ok", code: { code: stored, percent: res.discount_percent, prices } };
}

/** Check a typed referral code with no sign-in (MESITA-6759). */
export async function checkAddCode(client: SupabaseClient, code: string, listCents: number[]): Promise<CodeAnswer> {
  try {
    const res = await invokeAddEF<{ partner_code?: unknown; discount_percent?: unknown; prices?: unknown }>(
      client,
      "consumer-place-create-anonymous-get",
      { partner_code: code, list_cents: listCents },
    );
    return codeAnswerOf(res, listCents);
  } catch (err) {
    return { kind: "refused", message: errorSentence(err) };
  }
}

type StartAnswer =
  /** `building`: another add is still building it (MESITA-6926), so it is not open yet. */
  | { kind: "exists"; id: string; slug: string; building?: boolean }
  | { kind: "checkout"; url: string }
  | { kind: "free" }
  /** The referral code was refused: its sentence goes under the field. */
  | { kind: "code"; message: Sentence }
  | { kind: "refused"; error: string | null };

/** Open Stripe Checkout for one new place, alone or + Premier (MESITA-6756). */
export async function startAdd(
  client: SupabaseClient,
  input: { googlePlaceId: string; name: string; returnUrl: string; plan?: 0 | 1 | 2; code?: string | null },
): Promise<StartAnswer> {
  try {
    const res = await invokeAddEF<{
      exists?: boolean;
      place?: { id?: unknown; slug?: unknown; building?: unknown };
      url?: unknown;
    }>(client, "consumer-place-create-anonymous-start", {
      google_place_id: input.googlePlaceId,
      name: input.name,
      return_url: input.returnUrl,
      plan: input.plan ?? 0,
      ...(input.code ? { partner_code: input.code } : {}),
    });
    if (res.exists === true && typeof res.place?.id === "string") {
      return {
        kind: "exists",
        id: res.place.id,
        slug: str(res.place.slug) ?? "",
        ...(res.place.building === true ? { building: true } : {}),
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
    const message = input.code ? errorSentence(err) : null;
    if (message) return { kind: "code", message };
    return {
      kind: "refused",
      error: err instanceof Error ? err.message : null,
    };
  }
}

type AddPayment = {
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
  /** `building` while its first build runs (MESITA-6926): the dialog waits. */
  place: { id: string; slug: string; building?: boolean } | null;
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
