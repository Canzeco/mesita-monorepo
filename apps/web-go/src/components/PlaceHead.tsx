import type { GoPlace } from "@/lib/place";

/** The place a step is about: photo, name, area. */
export function PlaceHead({ place }: { place: GoPlace }) {
  return (
    <div className="place">
      {/* The stored photo is already sized for this box. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {place.photo ? <img src={place.photo} alt="" width={640} height={360} fetchPriority="high" /> : null}
      <p className="place-name">{place.name}</p>
      {place.area ? <p className="soft">{place.area}</p> : null}
    </div>
  );
}
