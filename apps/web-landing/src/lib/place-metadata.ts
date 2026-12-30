import type { Metadata } from "next";

import { placeCanonicalRef, readPlaceRecordOnce } from "./load-place";
import {
  PLACE_PREVIEW_SIZE,
  placePreviewImagePath,
  placePreviewLine,
} from "./place-preview";

/** "KOLI, Del Valle, Monterrey" (MESITA-8167): the name, then the area and the
 *  city Mesita holds, so a search result says where the place is. A part the
 *  title already says is not said twice; a missing one is left out. */
function placeTitle(name: string, zone: unknown, city: unknown): string {
  let title = name.trim();
  for (const raw of [zone, city]) {
    const part = typeof raw === "string" ? raw.trim() : "";
    if (part && !title.toLowerCase().includes(part.toLowerCase()))
      title += `, ${part}`;
  }
  return title;
}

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
  // The page's own title and description say the city; the shared card keeps
  // the name and the line its picture carries.
  const { city } = record.row;
  const title = placeTitle(place.name, place.zone, city);
  const where = typeof city === "string" ? city.trim() : "";
  const description =
    line && where && !line.toLowerCase().includes(where.toLowerCase())
      ? `${line}, ${where}`
      : line;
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
    title,
    description: description || undefined,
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
