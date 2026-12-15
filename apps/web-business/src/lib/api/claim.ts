"use server";

// Add a place and Claim: find and preview a listing, the add's tier step
// and its paid Checkout, the claim request, and the claim call's code.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";

// ── Claim ───────────────────────────────────────────────────────────────

/** A search row (MESITA-3112): a Mesita place (`id`) or a Google listing
 *  Mesita doesn't hold yet (`google_place_id`, "Add and claim"). */
export type FoundPlace = {
  id: string | null;
  google_place_id: string | null;
  name: string | null;
  address: string | null;
  photo: string | null;
  masked_phone: string | null;
  phone_on_listing: boolean;
  mine: "owner" | "expired" | "pending" | null;
  /** Someone else holds the owner seat: their email, masked (`p•••@canzeco.com`, MESITA-3155). */
  claimed_by?: string | null;
};

/** A Mesita place, the only kind the claim form takes. */
export type ClaimablePlace = FoundPlace & { id: string };

export async function findPlaces(input: { q?: string; placeId?: string; sessionToken?: string }): Promise<Result<FoundPlace[]>> {
  const r = await efInvoke<{ places: FoundPlace[] }>("business-place-find", {
    q: input.q,
    place_id: input.placeId,
    sessionToken: input.sessionToken,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.places ?? [] };
}

/** Google's preview of a listing Mesita doesn't hold (MESITA-3138): read
 *  once when the Add dialog opens, never stored. `photoUrl` is Google's own
 *  short-lived link; `photoAuthor` is the credit Google requires. */
export type GooglePreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  photoAuthor: string | null;
  mapsUrl: string | null;
};

export async function previewGooglePlace(googlePlaceId: string): Promise<Result<GooglePreview>> {
  const r = await efInvoke<{ preview: GooglePreview }>("business-place-find", { preview_place_id: googlePlaceId });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.preview };
}

/** Adds a Google listing to Mesita (get-or-create); the id to claim. Asked
 *  again with the same id, it answers whether the place is still building. */
export async function createPlace(googlePlaceId: string): Promise<Result<{ placeId: string; created: boolean; building: boolean }>> {
  const r = await efInvoke<{ created: boolean; building?: boolean; place: { id: string; state?: string } }>("business-place-create", { googlePlaceId });
  if (!r.ok) return fail(r);
  // `building`: its first build is running, about two minutes (MESITA-6926).
  const building = r.data.place.state === "building" || (r.data.place.state === undefined && r.data.building === true);
  return { ok: true, data: { placeId: r.data.place.id, created: r.data.created === true, building } };
}

// ── Add and claim's tier step (MESITA-6478) ─────────────────────────────────
// "Add place" (US$20) / "Add place with Premier" (US$200) before payment (MESITA-6697, MESITA-6759), the same
// paid add as the phone's consumer door (business-place-create's `action`s).
// Every amount is the server's; nothing here computes money.

export type AddTierOption = {
  plan: 0 | 1 | 2;
  total_cents: number;
  recommended: boolean;
  /** Premier with `premier_subscriptions` on (MESITA-6466): the yearly
   *  price and the day it renews (YYYY-MM-DD, UTC). */
  renewal: { cents: number; on: string } | null;
};

export type AddTiers = { options: AddTierOption[]; noRefund: { en: string; es: string } | null; flowId: string | null };

/** The tier step's read: null while the flag is off or adding is free (Add
 *  and claim adds for free, as before). */
export async function getAddTiers(): Promise<Result<AddTiers | null>> {
  const r = await efInvoke<{ tiers?: unknown; options?: unknown; no_refund?: unknown; flow_id?: unknown }>("business-place-create", { action: "pricing" });
  if (!r.ok) return fail(r);
  if (r.data.tiers !== true || !Array.isArray(r.data.options)) return { ok: true, data: null };
  const options: AddTierOption[] = [];
  for (const raw of r.data.options as Array<Record<string, unknown>>) {
    const plan = raw.plan;
    if ((plan !== 0 && plan !== 1 && plan !== 2) || typeof raw.total_cents !== "number") return { ok: true, data: null };
    options.push({
      plan,
      total_cents: raw.total_cents,
      recommended: raw.recommended === true,
      renewal:
        raw.renews === true && typeof raw.renewal_cents === "number" && typeof raw.renews_on === "string"
          ? { cents: raw.renewal_cents, on: raw.renews_on }
          : null,
    });
  }
  // MESITA-6697: two options, "Add place" and "Add place with Premier".
  if (options.length !== 2) return { ok: true, data: null };
  options.sort((a, b) => a.plan - b.plan);
  const nr = r.data.no_refund as { en?: unknown; es?: unknown } | null | undefined;
  const noRefund = nr && typeof nr.en === "string" && typeof nr.es === "string" ? { en: nr.en, es: nr.es } : null;
  return { ok: true, data: { options, noRefund, flowId: typeof r.data.flow_id === "string" ? r.data.flow_id : null } };
}

export type AddCodeAnswer =
  | { kind: "ok"; code: string; percent: number; prices: Record<number, number> }
  /** The code is refused, with the server's sentence in both languages. */
  | { kind: "refused"; message: { en: string; es: string } | null; error: string }
  | { kind: "off" };

/** The referral code on the paid add (MESITA-6759): business-partner-code-check
 *  with no place yet, so nothing is saved. `prices`: each list amount's charge
 *  with the code, the server's figures. */
export async function checkAddCode(code: string, listCents: readonly number[]): Promise<AddCodeAnswer> {
  const r = await efInvoke<{ partner_code?: string; discount_percent?: number; prices?: Array<{ list_cents?: unknown; charge_cents?: unknown }> }>(
    "business-partner-code-check",
    { code, list_cents: listCents },
  );
  if (!r.ok) return r.code === "not_available" ? { kind: "off" } : { kind: "refused", message: codeSentence(r.data), error: r.error };
  const prices: Record<number, number> = {};
  for (const p of r.data.prices ?? []) if (typeof p.list_cents === "number" && typeof p.charge_cents === "number") prices[p.list_cents] = p.charge_cents;
  const { partner_code: stored, discount_percent: percent } = r.data;
  if (typeof stored !== "string" || typeof percent !== "number" || !listCents.every((c) => prices[c] !== undefined)) {
    return { kind: "refused", message: null, error: "The code could not be checked" };
  }
  return { kind: "ok", code: stored, percent, prices };
}

function codeSentence(data: unknown): { en: string; es: string } | null {
  const m = (data as { message?: { en?: unknown; es?: unknown } } | null)?.message;
  return m && typeof m.en === "string" && typeof m.es === "string" ? { en: m.en, es: m.es } : null;
}

/** Whether referral codes are on (genesis_partners); a failed read says no. */
export async function addCodesOn(): Promise<boolean> {
  const r = await efInvoke<{ on?: boolean }>("business-partner-code-check", { probe: true });
  return r.ok && r.data.on === true;
}

type PaidAddStart =
  | { kind: "checkout"; url: string; rowId: string }
  | { kind: "exists"; placeId: string; building: boolean }
  | { kind: "free" };

/** Opens the add's Stripe Checkout (one payment: the place, or the place and
 *  a year of Premier; with `premier_subscriptions` on, Premier is one
 *  subscription Checkout, the add plus the first year). `returnUrl`: this page;
 *  Stripe appends ?place_create=<row>[&cancel=1]. */
export async function startPaidAdd(input: {
  googlePlaceId: string;
  name: string | null;
  plan: 0 | 1 | 2;
  returnUrl: string;
  flowId: string | null;
  /** The checked referral code; the start checks it again. */
  partnerCode: string | null;
}): Promise<Result<PaidAddStart>> {
  const r = await efInvoke<{ exists?: boolean; place?: { id?: string; building?: boolean } | null; url?: unknown; row_id?: unknown }>("business-place-create", {
    action: "start",
    google_place_id: input.googlePlaceId,
    plan: input.plan,
    return_url: input.returnUrl,
    ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.flowId ? { flow_id: input.flowId } : {}),
  });
  if (!r.ok) {
    if (r.code === "free_mode") return { ok: true, data: { kind: "free" } };
    return fail(r);
  }
  if (r.data.exists === true && typeof r.data.place?.id === "string") {
    return { ok: true, data: { kind: "exists", placeId: r.data.place.id, building: r.data.place.building === true } };
  }
  if (typeof r.data.url === "string" && r.data.url.startsWith("https://") && typeof r.data.row_id === "string") {
    return { ok: true, data: { kind: "checkout", url: r.data.url, rowId: r.data.row_id } };
  }
  return { ok: false, error: "The payment didn't start.", code: null };
}

type PaidAddStatus = "open" | "paid" | "creating" | "created" | "refund_pending" | "refunded" | "expired" | "disputed";

/** One paid add's status, moved along; `cancel`: Checkout's cancel return. */
export async function getPaidAdd(rowId: string, cancel = false): Promise<Result<{ status: PaidAddStatus; placeId: string | null; building: boolean; name: string | null }>> {
  const r = await efInvoke<{ status?: unknown; place?: { id?: unknown; building?: unknown } | null; name?: unknown }>("business-place-create", {
    action: "status",
    row_id: rowId,
    ...(cancel ? { cancel: true } : {}),
  });
  if (!r.ok) return fail(r);
  const status = typeof r.data.status === "string" ? (r.data.status as PaidAddStatus) : "open";
  const placeId = typeof r.data.place?.id === "string" ? r.data.place.id : null;
  // `building`: the place exists and its first build runs (MESITA-6926).
  const building = r.data.place?.building === true;
  return { ok: true, data: { status, placeId, building, name: typeof r.data.name === "string" ? r.data.name : null } };
}

export type ClaimOutcome = "verified" | "pending" | "already_pending" | "already_owner" | "needs_details";

export async function requestVerification(input: {
  placeId: string;
  name?: string;
  role?: string;
  contact?: string;
  note?: string;
  /** The Upgrade's flow (MESITA-6467), when Upgrade started this claim. */
  flowId?: string | null;
}): Promise<Result<ClaimOutcome>> {
  const r = await efInvoke<{ outcome: ClaimOutcome }>("business-verification-request", {
    place_id: input.placeId,
    name: input.name,
    role: input.role,
    contact: input.contact,
    note: input.note,
    ...(input.flowId ? { flow_id: input.flowId } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.outcome };
}

/** The claim call (MESITA-3127): a call to the place's listing phone says a 6-digit code. */
/** `test`: calls are off (MESITA-3148) and the code is 123456. */
export async function callPlaceCode(
  placeId: string,
  flowId?: string | null,
): Promise<Result<{ outcome: "calling" | "already_owner"; maskedPhone: string | null; minutes: number; test: boolean }>> {
  const r = await efInvoke<{ outcome: "calling" | "already_owner"; masked_phone?: string | null; minutes?: number; test?: boolean }>(
    "business-place-code-call",
    { place_id: placeId, ...(flowId ? { flow_id: flowId } : {}) },
  );
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: { outcome: r.data.outcome, maskedPhone: r.data.masked_phone ?? null, minutes: r.data.minutes ?? 10, test: r.data.test === true },
  };
}

/** The code the call said. `tries_left` comes back on a wrong code. */
export async function checkPlaceCode(placeId: string, code: string): Promise<Result<"verified">> {
  const r = await efInvoke<{ outcome: "verified" }>("business-place-code-check", { place_id: placeId, code });
  if (!r.ok) return fail(r);
  return { ok: true, data: "verified" };
}
