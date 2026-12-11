import { SlideOverShell } from "@/components/guest/overlay/SlideOverShell";
import { PlaceLoading } from "@/components/guest/place/PlaceLoading";
import { DiscoverScreen } from "@/components/guest/search/DiscoverScreen";

// A pasted place loading (MESITA-6746, Pato: "that placeholder is wrong"):
// the skeleton sits where the place will, in the centred modal over
// Discover's map, as PlacePage draws the loaded place; not a full page.
export default function PlaceRouteLoading() {
  return (
    <>
      <SlideOverShell>
        <PlaceLoading />
      </SlideOverShell>
      <div className="hidden min-h-0 flex-1 flex-col md:flex">
        <DiscoverScreen />
      </div>
    </>
  );
}
