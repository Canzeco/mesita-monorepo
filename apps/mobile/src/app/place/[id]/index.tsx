import { useLocalSearchParams, useRouter } from "expo-router";


import { useActiveLocation, useSaved, useSharePlace, useToggleSaved, type CatalogPlace } from "@/features/discovery";
import { PlaceScreen } from "@/features/place/screens/place-screen";
import { useLiveTables, whenLine } from "@/features/reservations";
import { BIDS_SOON } from "@/features/pay";

export { RouteError as ErrorBoundary } from "@/features/auth";

const stub = (id: string): CatalogPlace => ({
  id, slug: null, name: "", category: null, photo: null, priceLevel: null, rating: null, reviews: null,
  hours: null, timezone: null, zone: null, distanceKm: null, isPremier: false, isAd: false, lat: null, lng: null,
});

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const placeId = typeof id === "string" ? id : "";
  const here = useActiveLocation().location;
  const saved = useSaved();
  const toggle = useToggleSaved();
  const share = useSharePlace();
  // The guest's one live table here (MESITA-3640).
  const live = useLiveTables().get(placeId) ?? null;
  const on = saved.data?.ids.includes(placeId) ?? false;
  const go = (page: "contact" | "offers") => router.push({ pathname: `/place/[id]/${page}`, params: { id: placeId } });
  return (
    <PlaceScreen
      id={placeId}
      center={here ? { lat: here.lat, lng: here.lng } : null}
      saved={on}
      onSave={() => {
        toggle.mutate({ place: saved.data?.places.find((row) => row.id === placeId) ?? stub(placeId), on: !on });
        return true;
      }}
      onShare={(place) => void share(place)}
      table={live ? { when: whenLine(live.when, live.timezone), confirmed: live.confirmed } : null}
      onReserve={() => router.push({ pathname: "/reserve/[placeId]", params: { placeId } })}
      onOffers={() => go("offers")}
      // Coming soon needs no account (MESITA-6839); its own page in the
      // place's stack, like Buy Credits (MESITA-6959).
      onBid={() => (BIDS_SOON ? router.push({ pathname: "/place/[id]/bid-soon", params: { id: placeId } }) : router.push("/pay/bid"))}
      onUpgrade={() => router.push({ pathname: "/place/[id]/upgrade", params: { id: placeId } })}
      // The native Loyalty Card (MESITA-5428).
      onCredits={() => router.push({ pathname: "/wallet/place/[id]", params: { id: placeId } })}
      onOpenMenu={(index) => router.push({ pathname: "/place/[id]/menu", params: { id: placeId, index: String(index) } })}
      onContact={() => go("contact")}
      onBack={() => router.back()}
    />
  );
}
