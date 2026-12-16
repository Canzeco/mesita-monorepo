import { z } from "zod";

import { callAdmin, callBusiness } from "@/lib/edge";

// ADMIN's reads and writes (web-business places/[id]/admin, Mesita staff
// only): the claim requests and their decision, the staff writes of Special
// actions, and the internal fields business-place-get adds only for a
// super-admin. Every door refuses anyone else. Two are admin doors
// (MESITA-6393): the enrichment read and Deep Update, as on the web.

const str = z.string().nullish().catch(null);

const adminRead = z.object({
  place: z
    .object({
      id: z.string(),
      name: str,
      state: str,
      content_state: str,
      enriched: z.boolean().nullish().catch(null),
      enriched_at: str,
      google_place_id: str,
      created_at: str,
      updated_at: str,
      embedding_source_text: str,
      embedding: z.union([z.string(), z.array(z.number())]).nullish().catch(null),
      // The state cards' facts (Admin II): read loosely by each card, so an
      // older or newer payload reads "?" rather than failing the page.
      seeded: z.boolean().nullish().catch(null),
      listed: z.boolean().nullish().catch(null),
      business_state: str,
      business_state_at: str,
      boost_tier: z.number().nullish().catch(null),
      reservations_enabled: z.boolean().nullish().catch(null),
      google_found: z.boolean().nullish().catch(null),
      instagram_found: z.boolean().nullish().catch(null),
      facebook_found: z.boolean().nullish().catch(null),
      scores: z.unknown().optional(),
      foursquare_details: z.unknown().optional(),
      google_id: z.unknown().optional(),
      visiting_hours: z.unknown().optional(),
      visiting_weights: z.unknown().optional(),
      hours: z.unknown().optional(),
    })
    .passthrough(),
  role: str,
});
export type AdminPlace = z.infer<typeof adminRead>["place"];

/** business-place-get with the staff-only fields; `staff` says whether the
 *  caller is Mesita staff (anyone else leaves Admin for Profile). */
export async function getAdminPlace(placeId: string, signal?: AbortSignal): Promise<{ place: AdminPlace; staff: boolean }> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, adminRead, { signal });
  return { place: r.place, staff: r.role === "superadmin" };
}

const pending = z.object({
  id: z.string(),
  place_name: str,
  name: z.string().catch("Unknown"),
  role: z.string().catch(""),
  contact: str,
  /** The server's wa.me link; null when the number is not E.164, so no guessed chat opens. */
  whatsapp_url: str,
  note: str,
  created_at: z.string(),
  phone: str,
  instagram_handle: str,
  member_number: str,
});
export type PendingRequest = z.infer<typeof pending>;

/** business-verifications-list for one place: the requests waiting. */
export async function listVerifications(placeId: string, signal?: AbortSignal): Promise<PendingRequest[]> {
  const r = await callBusiness("business-verifications-list", { place_id: placeId }, z.object({ pending: z.array(pending).nullish().catch(null) }), { signal });
  return r.pending ?? [];
}

const ok = z.unknown();

/** business-verification-decide: approve or reject a request, or revoke an owner. */
export async function decideVerification(input: { requestId: string; decision: "approve" | "reject"; note?: string } | { managerId: string; decision: "revoke"; note?: string }): Promise<void> {
  const body = "managerId" in input ? { manager_id: input.managerId, decision: "revoke", note: input.note } : { request_id: input.requestId, decision: input.decision, note: input.note };
  await callBusiness("business-verification-decide", body, ok, { mutation: true });
}

/** business-place-enrich: the whole Enricher run, started. */
export async function enrichPlace(placeId: string): Promise<void> {
  await callBusiness("business-place-enrich", { placeId }, ok, { mutation: true });
}

/** business-place-google-update: Google's factuals, never the photos; pins kept. */
export async function updatePlaceGoogle(placeId: string): Promise<void> {
  await callBusiness("business-place-google-update", { placeId }, ok, { mutation: true });
}

const googleIdSet = z.object({ updated: z.boolean().nullish().catch(null), updateError: str });

/** business-place-google-id-set: the place's right Google Place ID, then Fast Update (MESITA-7107). */
export async function setPlaceGoogleId(placeId: string, googlePlaceId: string): Promise<{ updated: boolean; updateError: string | null }> {
  const r = await callBusiness("business-place-google-id-set", { placeId, googlePlaceId }, googleIdSet, { mutation: true });
  return { updated: r.updated === true, updateError: r.updateError ?? null };
}

/** The same door with `forget`: an ID that was never this place's leaves its history. */
export async function forgetPlaceGoogleId(placeId: string, googlePlaceId: string): Promise<void> {
  await callBusiness("business-place-google-id-set", { placeId, googlePlaceId, forget: true }, ok, { mutation: true });
}

/** business-place-listed-set: guest visibility (places.state). */
export async function setPlaceListed(placeId: string, listed: boolean): Promise<void> {
  await callBusiness("business-place-listed-set", { placeId, listed }, ok, { mutation: true });
}

/** admin-place-reviews-reload, source "sync": Deep Update (Google stars, the
 *  Google reviews, Instagram and Facebook followers). */
export async function deepUpdatePlace(placeId: string): Promise<void> {
  await callAdmin("admin-place-reviews-reload", { placeId, source: "sync" }, ok, { mutation: true });
}

const enrichment = z.object({
  state: z.object({ content_state: str, last_enriched_at: str }).nullish().catch(null),
});
export type EnrichmentState = { content_state: string | null; last_enriched_at: string | null };

/** admin-place-enrichment-get: whether a Rebuild is in flight now
 *  (MESITA-6926: no screen draws it now). Null when the place has no state. */
export async function getEnrichment(placeId: string, signal?: AbortSignal): Promise<EnrichmentState | null> {
  const r = await callAdmin("admin-place-enrichment-get", { placeId }, enrichment, { signal });
  return r.state ? { content_state: r.state.content_state ?? null, last_enriched_at: r.state.last_enriched_at ?? null } : null;
}
