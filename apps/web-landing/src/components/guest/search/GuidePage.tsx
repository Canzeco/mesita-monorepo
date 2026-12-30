import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { say } from "@/i18n/say";
import { guestTexts } from "@/i18n/server-texts";
import { cityById } from "@/lib/cities";
import { cityHref } from "@/lib/guide-address";
import { citiesByPlaces, isListedCity } from "@/lib/guide-cities";
import { citySeed, placesPerCity } from "@/lib/guide-server";
import { guestTitle, requestLanguage } from "@/lib/request-language";

import { DiscoverScreen } from "./DiscoverScreen";

// THE GUIDE'S PAGES (MESITA-8167): `/discover`, and a page per city in English
// (`/discover/<city>`) and Spanish (`/es/discover/<city>`). One screen, opened
// on that city, its first list and every place's link already in the HTML.
// What the pages read and what happens without it: lib/guide-server.ts.

export async function GuidePage({
  cityId,
  initialQuery,
}: {
  cityId: string;
  initialQuery?: string;
}) {
  const [seed, counts] = await Promise.all([citySeed(cityId), placesPerCity()]);
  return (
    <DiscoverScreen
      initialQuery={initialQuery}
      seed={seed}
      cityOrder={counts ? citiesByPlaces(counts) : null}
    />
  );
}

type CityProps = { params: Promise<{ city: string }> };

/** One city's page. A city we do not list answers the site's 404. */
export async function CityGuidePage({ params }: CityProps) {
  const city = cityById((await params).city);
  if (!city) notFound();
  return <GuidePage cityId={city.id} />;
}

/** Its own canonical, both languages named, and out of search while the city
 *  has too few places. An unknown count is no reason to leave it out. */
export function cityMetadata(spanish: boolean) {
  return async ({ params }: CityProps): Promise<Metadata> => {
    const city = cityById((await params).city);
    if (!city)
      return {
        title: await guestTitle("notFound"),
        alternates: { canonical: null },
      };
    const [language, counts] = await Promise.all([
      requestLanguage(),
      placesPerCity(),
      guestTexts(),
    ]);
    const title = say("guest.title.city", { city: city.name }, language);
    const description = say(
      "guest.title.cityDescription",
      { city: city.name },
      language,
    );
    const url = cityHref(city.id, spanish);
    const english = cityHref(city.id, false);
    return {
      title,
      description,
      alternates: {
        canonical: url,
        languages: {
          en: english,
          es: cityHref(city.id, true),
          "x-default": english,
        },
      },
      openGraph: {
        title,
        description,
        siteName: "Mesita",
        type: "website",
        url,
        images: ["/opengraph-image"],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: ["/opengraph-image"],
      },
      ...(counts && !isListedCity(counts.get(city.id) ?? 0)
        ? { robots: { index: false, follow: true } }
        : {}),
    };
  };
}
