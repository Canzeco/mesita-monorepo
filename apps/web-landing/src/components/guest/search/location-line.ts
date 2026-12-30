import type { SearchSuggestion } from "@/lib/api/search-suggest";
import type { useT } from "@/i18n/useT";

type LocationRow = Extract<SearchSuggestion, { kind: "location" }>;

/** The phone's locationTypeLabel, as an i18n key. */
function locationKey(type: string | null): string {
  switch (type) {
    case "locality":
      return "city";
    case "administrative_area_level_1":
      return "state";
    case "administrative_area_level_2":
      return "region";
    case "country":
      return "country";
    case "postal_code":
      return "postal";
    case "neighborhood":
    case "sublocality":
    case "sublocality_level_1":
      return "neighborhood";
    case "route":
    case "street_address":
    case "premise":
    case "subpremise":
      return "address";
    default:
      return "location";
  }
}

/** A city, a neighbourhood, a state: not an address, a hotel or an office. */
export function isArea(row: SearchSuggestion): row is LocationRow {
  if (row.kind !== "location") return false;
  return !["address", "postal", "location"].includes(
    locationKey(row.locationType),
  );
}

/** A Location's second line: "Neighborhood · Monterrey, Mexico". */
export function locationLine(
  t: ReturnType<typeof useT>,
  row: LocationRow,
): string {
  return [
    t(`guest.search.location.${locationKey(row.locationType)}`),
    row.secondaryText,
  ]
    .filter(Boolean)
    .join(" · ");
}
