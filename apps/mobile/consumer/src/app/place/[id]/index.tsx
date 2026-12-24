import { useLocalSearchParams, useRouter } from "expo-router";


import { useCapabilities } from "@/features/auth";
import { useActiveLocation, useSaved, useSharePlace, useToggleSaved, type CatalogPlace } from "@/features/discovery";
import { usePayBillOn, usePlaceBids } from "@/features/pay";
import { PlaceScreen } from "@/features/place/screens/place-screen";
import { reserveHref, useLiveTables, whenLine } from "@/features/reservations";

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
  const tables = useLiveTables();
  const live = tables.get(placeId) ?? null;
  const payBill = usePayBillOn(placeId);
  // Whether this place takes a bid now, the bids read's answer (MESITA-7775),
  // as the card of credits reads it. Asked only with Payments on.
  const takesBids = usePlaceBids(useCapabilities().payments ? placeId : "")?.takesBids === true;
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
      table={live ? { when: whenLine(live.when, live.timezone), confirmed: live.confirmed, label: live.label } : null}
      onReserve={() => router.push(reserveHref(tables, placeId))}
      onOffers={() => go("offers")}
      takesBids={takesBids}
      onPayBill={payBill ? () => router.push({ pathname: "/pay/code", params: { placeId } }) : null}
      onUpgrade={() => router.push({ pathname: "/place/[id]/upgrade", params: { id: placeId } })}
      onReport={() => router.push({ pathname: "/place/[id]/report", params: { id: placeId } })}
      // The native Loyalty Card (MESITA-5428).
      onCredits={() => router.push({ pathname: "/wallet/place/[id]", params: { id: placeId } })}
      onOpenMenu={(index) => router.push({ pathname: "/place/[id]/menu", params: { id: placeId, index: String(index) } })}
      onContact={() => go("contact")}
      onBack={() => router.back()}
    />
  );
}
