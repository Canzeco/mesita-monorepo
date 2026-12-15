import { z } from "zod";

import { EdgeError, callBusiness } from "@/lib/edge";

// Add a place and Claim (web-business lib/business-api.ts): find, preview a
// Google listing, add it, and the three ways to prove it is yours.

const found = z.object({
  id: z.string().nullish().catch(null),
  google_place_id: z.string().nullish().catch(null),
  name: z.string().nullish().catch(null),
  address: z.string().nullish().catch(null),
  photo: z.string().nullish().catch(null),
  masked_phone: z.string().nullish().catch(null),
  phone_on_listing: z.boolean().catch(false),
  mine: z.enum(["owner", "expired", "pending"]).nullish().catch(null),
  claimed_by: z.string().nullish().catch(null),
});

export type FoundPlace = z.infer<typeof found>;
export type ClaimablePlace = FoundPlace & { id: string };

export async function findPlaces(input: { q?: string; placeId?: string; sessionToken?: string }, signal?: AbortSignal): Promise<FoundPlace[]> {
  const r = await callBusiness(
    "business-place-find",
    { q: input.q, place_id: input.placeId, sessionToken: input.sessionToken },
    z.object({ places: z.array(found).catch([]) }),
    { signal },
  );
  return r.places;
}

const preview = z.object({
  name: z.string().catch(""),
  address: z.string().nullish().catch(null),
  category: z.string().nullish().catch(null),
  rating: z.number().nullish().catch(null),
  reviewCount: z.number().nullish().catch(null),
  photoUrl: z.string().nullish().catch(null),
  photoAuthor: z.string().nullish().catch(null),
});
export type GooglePreview = z.infer<typeof preview>;

/** Google's preview of a listing Mesita doesn't hold: read once, never stored. */
export async function previewGooglePlace(googlePlaceId: string, signal?: AbortSignal): Promise<GooglePreview> {
  const r = await callBusiness("business-place-find", { preview_place_id: googlePlaceId }, z.object({ preview }), { signal });
  return r.preview;
}

/** Adds a Google listing to Mesita (get-or-create); the id to claim. Asked
 *  again with the same id, it says whether the place is still `building`,
 *  its first build, about two minutes (MESITA-6926). */
export async function createPlace(googlePlaceId: string): Promise<{ placeId: string; created: boolean; building: boolean }> {
  const r = await callBusiness(
    "business-place-create",
    { googlePlaceId },
    z.object({
      created: z.boolean().catch(false),
      building: z.boolean().nullish().catch(null),
      place: z.object({ id: z.string(), state: z.string().nullish().catch(null) }),
    }),
  );
  const building = r.place.state ? r.place.state === "building" : r.building === true;
  return { placeId: r.place.id, created: r.created, building };
}

// ── Add and claim's tier step (MESITA-6478, web-business getAddTiers /
// startPaidAdd / getPaidAdd). Behind premier_subscriptions; every amount is
// the server's.

export type AddTierOption = { plan: 0 | 1 | 2; total_cents: number; recommended: boolean; renewal: { cents: number; on: string } | null };
export type AddTiers = { options: AddTierOption[]; noRefund: { en: string; es: string } | null; flowId: string | null };

const tierOption = z.object({
  plan: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  total_cents: z.number().int().positive(),
  recommended: z.boolean().catch(false),
  renews: z.boolean().optional().catch(undefined),
  renewal_cents: z.number().int().optional().catch(undefined),
  renews_on: z.string().optional().catch(undefined),
});

/** The tier step's read: null while the flag is off or adding is free. */
export async function getAddTiers(): Promise<AddTiers | null> {
  const r = await callBusiness(
    "business-place-create",
    { action: "pricing" },
    z.object({
      tiers: z.boolean().catch(false),
      options: z.array(tierOption).nullish().catch(null),
      no_refund: z.object({ en: z.string(), es: z.string() }).nullish().catch(null),
      flow_id: z.string().nullish().catch(null),
    }),
  );
  if (!r.tiers || !r.options || r.options.length !== 2) return null;
  const options = [...r.options]
    .sort((a, b) => a.plan - b.plan)
    .map((o) => ({
      plan: o.plan,
      total_cents: o.total_cents,
      recommended: o.recommended,
      renewal: o.renews && o.renewal_cents !== undefined && o.renews_on ? { cents: o.renewal_cents, on: o.renews_on } : null,
    }));
  return { options, noRefund: r.no_refund ?? null, flowId: r.flow_id ?? null };
}

export type PaidAddStart = { kind: "checkout"; url: string; rowId: string } | { kind: "exists"; placeId: string; building: boolean } | { kind: "free" };

/** Opens the add's Stripe Checkout; `free_mode` answers `free` (the free create serves). */
export async function startPaidAdd(input: { googlePlaceId: string; name: string | null; plan: 0 | 1 | 2; returnUrl: string; flowId: string | null; partnerCode: string | null }): Promise<PaidAddStart> {
  try {
    const r = await callBusiness(
      "business-place-create",
      {
        action: "start",
        google_place_id: input.googlePlaceId,
        plan: input.plan,
        return_url: input.returnUrl,
        ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
        ...(input.name ? { name: input.name } : {}),
        ...(input.flowId ? { flow_id: input.flowId } : {}),
      },
      z.object({ exists: z.boolean().optional(), place: z.object({ id: z.string(), building: z.boolean().nullish().catch(null) }).nullish(), url: z.string().optional(), row_id: z.string().optional() }),
      { mutation: true },
    );
    if (r.exists === true && r.place) return { kind: "exists", placeId: r.place.id, building: r.place.building === true };
    if (r.url?.startsWith("https://") && r.row_id) return { kind: "checkout", url: r.url, rowId: r.row_id };
    throw new Error("The payment didn't start.");
  } catch (err) {
    if (err instanceof EdgeError && err.code === "free_mode") return { kind: "free" };
    throw err;
  }
}

export type PaidAddStatus = "open" | "paid" | "creating" | "created" | "refund_pending" | "refunded" | "expired" | "disputed";

/** One paid add's status, moved along; `cancel`: the sheet closed unfinished. */
export async function getPaidAdd(rowId: string, cancel = false): Promise<{ status: PaidAddStatus; placeId: string | null; building: boolean }> {
  const r = await callBusiness(
    "business-place-create",
    { action: "status", row_id: rowId, ...(cancel ? { cancel: true } : {}) },
    z.object({
      status: z.enum(["open", "paid", "creating", "created", "refund_pending", "refunded", "expired", "disputed"]).catch("open"),
      place: z.object({ id: z.string(), building: z.boolean().nullish().catch(null) }).nullish().catch(null),
    }),
  );
  // `building`: the place exists and its first build runs (MESITA-6926).
  return { status: r.status, placeId: r.place?.id ?? null, building: r.place?.building === true };
}

export type ClaimOutcome = "verified" | "pending" | "already_pending" | "already_owner" | "needs_details";

export async function requestVerification(input: {
  placeId: string;
  name: string;
  role: string;
  contact: string;
  note: string;
  /** The Upgrade's flow (MESITA-6467), when Upgrade started this claim. */
  flowId?: string | null;
}): Promise<ClaimOutcome> {
  const r = await callBusiness(
    "business-verification-request",
    {
      place_id: input.placeId,
      name: input.name,
      role: input.role,
      contact: input.contact,
      note: input.note,
      ...(input.flowId ? { flow_id: input.flowId } : {}),
    },
    z.object({ outcome: z.enum(["verified", "pending", "already_pending", "already_owner", "needs_details"]) }),
  );
  return r.outcome;
}

/** A call to the listing's phone says a 6-digit code; `test`: calls are off and the code is 123456. */
export async function callPlaceCode(placeId: string, flowId?: string | null): Promise<{ outcome: "calling" | "already_owner"; test: boolean }> {
  const r = await callBusiness(
    "business-place-code-call",
    { place_id: placeId, ...(flowId ? { flow_id: flowId } : {}) },
    z.object({ outcome: z.enum(["calling", "already_owner"]), test: z.boolean().nullish().catch(null) }),
  );
  return { outcome: r.outcome, test: r.test === true };
}

export async function checkPlaceCode(placeId: string, code: string): Promise<void> {
  await callBusiness("business-place-code-check", { place_id: placeId, code }, z.object({ outcome: z.literal("verified") }));
}
