import { useLocalSearchParams, useRouter } from "expo-router";


import { useActiveLocation, useSaved, useSharePlace, useToggleSaved, type CatalogPlace } from "@/features/discovery";
import { usePayBillOn } from "@/features/pay";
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
      onPayBill={payBill ? () => router.push({ pathname: "/pay/code", params: { placeId } }) : null}
      // Coming soon needs no account (MESITA-6839); its own page in the
      // place's stack, like Buy Credits (MESITA-6959).
      onBid={() => router.push("/pay/bid")}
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
