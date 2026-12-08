import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// The profile editor's one read and one write (web-business place-manage
// actions.ts): business-place-get carries the place row and everything the
// editor offers; business-place-update takes a patch of changed keys.

const range = z.object({ open: z.string().nullish().catch(null), close: z.string().nullish().catch(null) });
const strOrNull = z.string().nullish().catch(null).transform((v) => v ?? null);
const numOrNull = z.union([z.number(), z.string()]).nullish().catch(null).transform((v) => (v == null ? null : v));

export const placeRow = z
  .object({
    id: z.string(),
    name: strOrNull,
    description: strOrNull,
    tags: z.array(z.unknown()).nullish().catch(null),
    family_keys: z.array(z.unknown()).nullish().catch(null),
    phone: strOrNull,
    hours: z.record(z.string(), z.array(range).nullish().catch(null)).nullish().catch(null),
    operator_fields: z.array(z.string()).nullish().catch(null),
    google_name: strOrNull,
    price_level: z.number().nullish().catch(null),
    currency: strOrNull,
    google_types: z.array(z.unknown()).nullish().catch(null),
    category: strOrNull,
    google_place_id: strOrNull,
    google_address: z.unknown().optional(),
    address: strOrNull,
    zone: strOrNull,
    lat: z.number().nullish().catch(null),
    lng: z.number().nullish().catch(null),
    timezone: strOrNull,
    website_url: strOrNull,
    instagram_url: strOrNull,
    facebook_url: strOrNull,
    whatsapp_url: strOrNull,
    google_maps_url: strOrNull,
    uber_eats_url: strOrNull,
    opentable_url: strOrNull,
    foursquare_url: strOrNull,
    google_stars_overall: numOrNull,
    google_review_count: numOrNull,
    foursquare_popularity: numOrNull,
    instagram_followers_count: numOrNull,
    facebook_followers: numOrNull,
  })
  .passthrough();
export type ProfilePlace = z.infer<typeof placeRow>;

const family = z.object({ slug: z.string(), label: z.string(), emoji: z.string().catch(""), sortOrder: z.number().catch(0) });
const tag = z.object({ slug: z.string(), label_es: z.string().catch(""), label_en: z.string(), facet: z.string(), sort_order: z.number().catch(0) });
const facet = z.object({ slug: z.string(), emoji: z.string().catch(""), label_es: z.string().catch(""), label_en: z.string() });
const category = z.object({ slug: z.string(), label: z.string(), section: z.string().catch(""), sort_order: z.number().catch(0) });
const limit = z.object({ max: z.number() }).nullish().catch(null);

const profileRead = z.object({
  families: z.array(family).catch([]),
  categories: z.array(category).catch([]),
  tags: z.array(tag).catch([]),
  facets: z.array(facet).catch([]),
  fieldLimits: z
    .object({ placeName: limit, description: limit, tagsPerPlace: limit, familiesPerPlace: limit, photos: limit })
    .partial()
    .nullish()
    .catch(null),
});
export type FamilyOption = z.infer<typeof family>;
export type TagOption = z.infer<typeof tag>;
export type TagFacet = z.infer<typeof facet>;

export type FieldLimits = { placeNameMax: number; descriptionMax: number; tagsPerPlaceMax: number; familiesPerPlaceMax: number; photosMax: number };

export type ProfileData = {
  place: ProfilePlace;
  families: FamilyOption[];
  categories: Map<string, string>;
  tags: TagOption[];
  facets: TagFacet[];
  limits: FieldLimits;
};

const readAnswer = z.object({ place: placeRow, profile: profileRead.nullish().catch(null) });

/** business-place-get, read for the profile editor. */
export async function getProfile(placeId: string, signal?: AbortSignal): Promise<ProfileData> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, readAnswer, { signal });
  const p = r.profile;
  const l = p?.fieldLimits ?? {};
  return {
    place: r.place,
    families: p?.families ?? [],
    categories: new Map((p?.categories ?? []).map((c) => [c.slug, c.label])),
    tags: p?.tags ?? [],
    facets: p?.facets ?? [],
    limits: {
      placeNameMax: l.placeName?.max ?? 80,
      descriptionMax: l.description?.max ?? 500,
      tagsPerPlaceMax: l.tagsPerPlace?.max ?? 20,
      familiesPerPlaceMax: l.familiesPerPlace?.max ?? 7,
      photosMax: l.photos?.max ?? 10,
    },
  };
}

/** business-place-update: the patch's keys only; the fresh row back. */
export async function updatePlace(patch: Record<string, unknown> & { id: string }): Promise<ProfilePlace> {
  const r = await callBusiness("business-place-update", patch, z.object({ place: placeRow }));
  return r.place;
}
