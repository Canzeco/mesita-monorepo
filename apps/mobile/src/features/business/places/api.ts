import { z } from "zod";

import { callBusiness } from "@/lib/edge";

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

/** Adds a Google listing to Mesita (get-or-create); the id to claim. */
export async function createPlace(googlePlaceId: string): Promise<{ placeId: string; created: boolean; enriching: boolean }> {
  const r = await callBusiness(
    "business-place-create",
    { googlePlaceId },
    z.object({ created: z.boolean().catch(false), enriching: z.boolean().nullish().catch(null), place: z.object({ id: z.string() }) }),
  );
  return { placeId: r.place.id, created: r.created, enriching: r.enriching === true };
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
