import { useLocalSearchParams, useRouter } from "expo-router";


import { useGate, useMemberPush, useRequireAccount } from "@/features/auth";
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
  const { member } = useGate();
  // The guest's one live table here (MESITA-3640).
  const live = useLiveTables().get(placeId) ?? null;
  // Reserve and Offers ask a guest without an account first; Save
  // asks through the call table and is finished after sign-in (MESITA-5511).
  const memberPush = useMemberPush();
  const requireAccount = useRequireAccount();
  const on = saved.data?.ids.includes(placeId) ?? false;
  const go = (page: "contact" | "offers") =>
    page === "contact"
      ? router.push({ pathname: `/place/[id]/${page}`, params: { id: placeId } })
      : memberPush(`/place/${encodeURIComponent(placeId)}/${page}`);
  return (
    <PlaceScreen
      id={placeId}
      center={here ? { lat: here.lat, lng: here.lng } : null}
      saved={on}
      onSave={() => {
        if (!requireAccount(`/place/${encodeURIComponent(placeId)}`, { kind: "save", placeId })) return false;
        toggle.mutate({ place: saved.data?.places.find((row) => row.id === placeId) ?? stub(placeId), on: !on });
        return true;
      }}
      onShare={(place) => void share(place)}
      table={live ? { when: whenLine(live.when, live.timezone), confirmed: live.confirmed } : null}
      onReserve={() => memberPush(`/reserve/${encodeURIComponent(placeId)}`)}
      onOffers={() => go("offers")}
      // Coming soon needs no account (MESITA-6839).
      onBid={() => (BIDS_SOON ? router.push("/pay/bid-soon") : memberPush("/pay/bid"))}
      onUpgrade={() => memberPush(`/place/${encodeURIComponent(placeId)}/upgrade`)}
      // The native Loyalty Card (MESITA-5428); signed out, Credits goes where
      // Offers goes (MESITA-5142).
      onCredits={() => (member ? router.push({ pathname: "/wallet/place/[id]", params: { id: placeId } }) : go("offers"))}
      onOpenMenu={(index) => router.push({ pathname: "/place/[id]/menu", params: { id: placeId, index: String(index) } })}
      onContact={() => go("contact")}
      onBack={() => router.back()}
    />
  );
}
