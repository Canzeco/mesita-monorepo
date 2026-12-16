import { z } from "zod";

import { callEdge } from "@/lib/edge";

// WHAT GOOGLE SAYS ABOUT A PLACE BEFORE IT IS ADDED (MESITA-7138), and
// whether this guest may add it. One paid Google read per place: the screens
// that show it share one cached query (useAddPreview).

const text = z.string().nullish().catch(null);
const number = z.coerce.number().nullish().catch(null);

export type PlacePreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  /** Google requires the photo's author next to it. */
  photoAuthor: string | null;
  canAdd: boolean;
  /** The server's English line; the guest reads `reason` (verdictKey). */
  message: string;
  /** Which `search.generate.verdict.*` line, and its numbers (MESITA-5899):
   *  a refusal's why, or an allowed add's "paid" or "free". */
  reason: string | null;
  values: Record<string, string | number>;
};

/** The guest's line for a verdict (the deleted web guest app's verdictLine): its catalog key
 *  and values, the server's own words when this build does not know it. */
export function verdictLine(
  t: (key: string, values: Record<string, unknown>) => string,
  v: Pick<PlacePreview, "reason" | "values" | "message">,
): string {
  if (!v.reason) return v.message;
  return t(`search.generate.verdict.${v.reason}`, { ...v.values, defaultValue: v.message });
}

/** Google's facts for one place, before it is created. */
export async function previewGooglePlace(placeId: string, signal?: AbortSignal): Promise<PlacePreview> {
  const answer = await callEdge(
    "consumer-places-suggest",
    { previewPlaceId: placeId },
    z.object({
      preview: z.object({
        name: z.string().catch(""),
        address: text,
        category: text,
        rating: number,
        reviewCount: number,
        photoUrl: text,
        photoAuthor: text,
      }),
      addable: z
        .object({
          canAdd: z.boolean().catch(true),
          message: z.string().catch(""),
          reason: z.string().nullish().catch(null),
          values: z.record(z.string(), z.union([z.string(), z.number()])).nullish().catch(null),
        })
        .nullish()
        .catch(null),
    }),
    { signal },
  );
  return {
    name: answer.preview.name,
    address: answer.preview.address ?? null,
    category: answer.preview.category ?? null,
    rating: answer.preview.rating ?? null,
    reviewCount: answer.preview.reviewCount ?? null,
    photoUrl: answer.preview.photoUrl ?? null,
    photoAuthor: answer.preview.photoAuthor ?? null,
    canAdd: answer.addable?.canAdd ?? true,
    message: answer.addable?.message ?? "",
    reason: answer.addable?.reason ?? null,
    values: answer.addable?.values ?? {},
  };
}
