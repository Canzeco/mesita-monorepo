import type { Metadata } from "next";

import { readPlaceOnce, safeDecode } from "./load-place";
import { PLACE_PREVIEW_SIZE, placePreviewImagePath, placePreviewLine } from "./place-preview";

/** A SHARED PLACE LINK SHOWS THE PLACE (MESITA-4334): its name, its line and
 *  its own card, not Mesita's generic one. A failed read keeps the root's. */
export async function placeMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const place = await readPlaceOnce(id).catch(() => null);
  if (!place) return {};
  const line = placePreviewLine(place);
  const ref = safeDecode(id).trim();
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
