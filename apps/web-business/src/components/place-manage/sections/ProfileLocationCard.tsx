"use client";

// Profile › Location (MESITA-7019 split it out of PlaceSection.tsx).

import type { AdminPlace } from "../actions";
import { googleFormattedAddress } from "../google-location";
import { FromNote, PlainCard, SettingsRow } from "../SettingsRows";
import { useT } from "@/i18n/useT";

function locationAddress(place: AdminPlace): string {
  return (
    googleFormattedAddress(place.google_address) ||
    place.address?.trim() ||
    "—"
  );
}

export function ProfileLocationCard({ place }: { place: AdminPlace }) {
  const t = useT();
  return (
    <PlainCard title={t("profile.label.location")} sub={t("profile.locationSubtitle")}>
      {/* The address and Place ID are Google's; the zone is Mesita's,
          inferred on every Create and Enrich (MESITA-2937). */}
      <ul className="@container divide-hairline border-hairline divide-y border-t">
        <SettingsRow label={t("profile.label.googleAddress")} action={<FromNote />}>
          {locationAddress(place)}
        </SettingsRow>
        <SettingsRow label={t("profile.label.googlePlaceId")} action={<FromNote />}>
          <span className="break-all">{place.google_place_id?.trim() || "—"}</span>
        </SettingsRow>
        <SettingsRow label={t("profile.label.mesitaZone")} action={<FromNote whose="Mesita" />}>
          {place.zone?.trim() || "—"}
        </SettingsRow>
      </ul>
      {place.lat != null && place.lng != null ? (
        <iframe
          src={`https://maps.google.com/maps?q=${place.lat},${place.lng}&z=15&output=embed`}
          title={t("profile.label.mapOf", { name: place.name })}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="border-hairline block h-80 w-full border-0 border-t"
        />
      ) : null}
    </PlainCard>
  );
}
