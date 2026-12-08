import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// ADMIN's reads and writes (web-business places/[id]/admin, Mesita staff
// only): the claim requests and their decision, the staff writes of Special
// actions, and the internal fields business-place-get adds only for a
// super-admin. Every door refuses anyone else.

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

/** business-place-listed-set: guest visibility (places.state). */
export async function setPlaceListed(placeId: string, listed: boolean): Promise<void> {
  await callBusiness("business-place-listed-set", { placeId, listed }, ok, { mutation: true });
}
