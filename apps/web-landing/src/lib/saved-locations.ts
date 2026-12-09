// THE BUILT-IN PIN (MESITA-5008), cut from the old guest web's
// saved-locations.ts for Home on mesita.ai (MESITA-6436). A visitor here is
// always anonymous: no saved list, no server sync, no eviction. What is left
// is Distrito Tec, where a visitor with no location starts, as the phone
// does for an anonymous guest (apps/mobile discovery/model.ts DISTRITO_TEC).

export const DISTRITO_TEC_ID = "distrito-tec";
export const DISTRITO_TEC_POINT = { lat: 25.6514, lng: -100.2895 } as const;

export type SavedLocation = {
  id: string;
  /** The display name. */
  name: string;
  lat: number;
  lng: number;
  suggestedName: string | null;
  customName: string | null;
  formattedAddress: string | null;
};

export function displayName(l: Pick<SavedLocation, "customName" | "suggestedName">): string {
  return l.customName ?? l.suggestedName ?? "Saved location";
}

export function distritoTecLocation(): SavedLocation {
  const entry = {
    id: DISTRITO_TEC_ID,
    lat: DISTRITO_TEC_POINT.lat,
    lng: DISTRITO_TEC_POINT.lng,
    suggestedName: "Distrito Tec",
    customName: null,
    formattedAddress: "Monterrey",
  };
  return { ...entry, name: displayName(entry) };
}
