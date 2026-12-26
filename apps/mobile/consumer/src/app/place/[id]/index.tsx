import { useLocalSearchParams, useRouter } from "expo-router";

import { useActiveLocation, useSavedPlace, useSharePlace } from "@/features/discovery";
import { usePayBillOn, useTakesBids } from "@/features/pay";
import { PlaceScreen } from "@/features/place/screens/place-screen";
import { reserveHref, useLiveTables, whenLine } from "@/features/reservations";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const placeId = typeof id === "string" ? id : "";
  const here = useActiveLocation().location;
  const liked = useSavedPlace(placeId);
  const share = useSharePlace();
  // The guest's one live table here (MESITA-3640).
  const tables = useLiveTables();
  const live = tables.get(placeId) ?? null;
  const payBill = usePayBillOn(placeId);
  const takesBids = useTakesBids(placeId);
  const go = (page: "contact" | "offers") => router.push({ pathname: `/place/[id]/${page}`, params: { id: placeId } });
  return (
    <PlaceScreen
      id={placeId}
      center={here ? { lat: here.lat, lng: here.lng } : null}
      saved={liked.saved}
      onSave={liked.toggle}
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
