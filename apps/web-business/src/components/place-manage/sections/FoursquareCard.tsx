"use client";

// Foursquare (MESITA-4552, rebuilt by MESITA-4575, Pato: "I care about the
// analytics they throw about popularity of the place"): the popularity score
// leads; Foursquare's own rating and its tips and photos
// counts sit under them, small. Everything comes from one Places API read at
// match or deep-update time (`place_profiles.foursquare_details`), staff
// only. Name, address, categories and the rest stay stored, unshown.
// NO BUSIEST HOURS HERE (Pato, 2026-11-30, MESITA-5337: "busy hours are not
// from Foursquare … Google Places via Apify, or inferred by an LLM"): the
// Visiting hours card is the one place busy times show.

import { MapPinIcon } from "@phosphor-icons/react/dist/ssr";
import type { AdminPlace } from "../actions";
import { ReadField, SectionCard } from "@/components/ui/manage";
import { formatAbsoluteUtc } from "@/lib/format";

type Details = {
  popularity?: number;
  rating?: number;
  stats?: { total_ratings?: number; total_tips?: number; total_photos?: number };
};

export function FoursquareCard({ place }: { place: AdminPlace }) {
  const p = place as Record<string, unknown>;
  const url = typeof p.foursquare_url === "string" ? p.foursquare_url : null;
  const d = p.foursquare_details && typeof p.foursquare_details === "object" ? p.foursquare_details as Details : null;
  const at = typeof p.foursquare_details_at === "string" ? p.foursquare_details_at : null;
  return (
    <SectionCard
      icon={<MapPinIcon size={20} />}
      title="Foursquare"
      subtitle={url ? (at ? `Read ${formatAbsoluteUtc(at)}.` : "Linked; details not read yet.") : "Not linked to Foursquare yet."}
    >
      <div className="mt-5 flex flex-col gap-4">
        {typeof d?.popularity === "number" ? (
          <ReadField label="Popularity">
            <span className="text-foreground text-ds-title-2 font-semibold tabular-nums">{d.popularity.toFixed(3)}</span>
            <span className="text-muted-foreground text-ds-caption-2 block">
              0 to 1, from real visits, against places nearby. Boosts Discovery&apos;s Popularity.
            </span>
          </ReadField>
        ) : null}
        {typeof d?.rating === "number" || d?.stats ? (
          <p className="text-muted-foreground text-ds-caption-2">
            {typeof d?.rating === "number"
              ? `Foursquare users rate it ${d.rating} / 10${d.stats?.total_ratings ? ` (${d.stats.total_ratings} ratings)` : ""}. `
              : ""}
            {d?.stats ? `${d.stats.total_tips ?? 0} tips · ${d.stats.total_photos ?? 0} photos.` : ""}
          </p>
        ) : null}
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="type-body w-fit underline underline-offset-4">
            Open on Foursquare
          </a>
        ) : null}
        {url && !d ? <p className="text-muted-foreground text-ds-caption-2">A Deep Update reads the details.</p> : null}
      </div>
    </SectionCard>
  );
}
