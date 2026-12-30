import { titledMetadata } from "@/lib/request-language";

import { GuidePage } from "@/components/guest/search/GuidePage";
import { DEFAULT_CITY_ID } from "@/lib/guide-address";

// DISCOVER (MESITA-6438, MESITA-6683): the map and its places, behind
// GUEST_WEB like every guest page, at /discover (MESITA-7297). proxy.ts
// sends `/` here (307) and /search and /home/* (308), `?q=` kept; with the
// switch off it answers /search itself with the "Open Mesita" page. The map fills the window under the top bar from lg
// (a place opens as a modal over it) and the top third of a phone.
//
// The Maps key is public by design (NEXT_PUBLIC_, restricted by HTTP referrer
// in Google Cloud). It lives on the mesita-web-landing Vercel project as a
// Config variable and is inlined at build time, so setting it needs a rebuild
// (MESITA-6484, MESITA-6487). With none, SearchMap draws its plain fallback
// and the cards still load.
export const dynamic = "force-dynamic";

// The tab reads "Mesita Guide · Mesita", in the request's language (MESITA-6456,
// MESITA-6685).
export const generateMetadata = titledMetadata("discover", {
  alternates: { canonical: "/discover" },
});

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** `?q=`, cut to 200 characters; the first one if repeated. */
function firstQ(raw: string | string[] | undefined): string {
  const q = Array.isArray(raw) ? raw[0] : raw;
  return (q ?? "").slice(0, 200);
}

export default async function SearchPage({ searchParams }: Props) {
  // `/discover?q=<words>` opens with them in the field, filtered as if typed
  // (MESITA-6628). The list in the HTML is Monterrey's, where it opens
  // (MESITA-8167).
  return (
    <GuidePage
      cityId={DEFAULT_CITY_ID}
      initialQuery={firstQ((await searchParams).q)}
    />
  );
}
