import type { Metadata } from "next";

import { placeCanonicalRef, readPlaceRecordOnce } from "./load-place";
import {
  PLACE_PREVIEW_SIZE,
  placePreviewImagePath,
  placePreviewLine,
} from "./place-preview";

/** A SHARED PLACE LINK SHOWS THE PLACE (MESITA-4334): its name, its line and
 *  its own card, not Mesita's generic one. A failed read keeps the root's. */
export async function placeMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const record = await readPlaceRecordOnce(id).catch(() => null);
  if (!record) return {};
  const place = record.detail;
  const line = placePreviewLine(place);
  // ONE ADDRESS PER PLACE (MESITA-6441): the slug, never the id and never a
  // `?s=` variant, so every spelling of the link points at one page.
  const ref = placeCanonicalRef(id, record.row);
  const image = {
    // The address the link names (its slug), so the card reads the same place.
    url: placePreviewImagePath(ref),
    ...PLACE_PREVIEW_SIZE,
    alt: line ? `${place.name} · ${line}` : place.name,
  };
  return {
    title: place.name,
    description: line || undefined,
    alternates: { canonical: `/place/${encodeURIComponent(ref)}` },
    openGraph: {
      title: place.name,
      description: line || undefined,
      siteName: "Mesita",
      type: "website",
      url: `/place/${encodeURIComponent(ref)}`,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: place.name,
      description: line || undefined,
      images: [image.url],
    },
  };
}

/** A PAGE UNDER A PLACE NAMES THE PLACE (MESITA-6456): Contact and a menu
 *  file keep the place's name in the tab, not the generic title. Their
 *  canonical is the place's own address; a failed read keeps the root's. */
export async function placeTitleMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const record = await readPlaceRecordOnce(id).catch(() => null);
  if (!record) return {};
  const ref = placeCanonicalRef(id, record.row);
  return {
    title: record.detail.name,
    alternates: { canonical: `/place/${encodeURIComponent(ref)}` },
  };
}
