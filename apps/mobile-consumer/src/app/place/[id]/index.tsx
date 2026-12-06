import { useLocalSearchParams, useRouter } from "expo-router";


import { useGate, useMemberPush, useRequireAccount } from "@/features/auth";
import { useActiveLocation, useSaved, useToggleSaved, type CatalogPlace } from "@/features/discovery";
import { PlaceScreen } from "@/features/place/screens/place-screen";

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
  const { member } = useGate();
  // Reserve, Offers and Report ask a guest without an account first; Save
  // asks through the call table and is finished after sign-in (MESITA-5511).
  const memberPush = useMemberPush();
  const requireAccount = useRequireAccount();
  const on = saved.data?.ids.includes(placeId) ?? false;
  const go = (page: "menu" | "contact" | "report" | "offers") =>
    page === "menu" || page === "contact"
      ? router.push({ pathname: `/place/[id]/${page}`, params: { id: placeId } })
      : memberPush(`/place/${encodeURIComponent(placeId)}/${page}`);
  return (
    <PlaceScreen
      id={placeId}
      center={here ? { lat: here.lat, lng: here.lng } : null}
      saved={on}
      onSave={() => requireAccount(`/place/${encodeURIComponent(placeId)}`, { kind: "save", placeId }) && toggle.mutate({ place: saved.data?.places.find((row) => row.id === placeId) ?? stub(placeId), on: !on })}
      onReserve={() => memberPush(`/reserve/${encodeURIComponent(placeId)}`)}
      onOffers={() => go("offers")}
      // The native Loyalty Card (MESITA-5428); signed out, Credits goes where
      // Offers goes (MESITA-5142).
      onCredits={() => (member ? router.push({ pathname: "/wallet/place/[id]", params: { id: placeId } }) : go("offers"))}
      onMenu={() => go("menu")}
      onOpenMenu={(index) => router.push({ pathname: "/place/[id]/menu", params: { id: placeId, index: String(index) } })}
      onContact={() => go("contact")}
      onReport={() => go("report")}
      onBack={() => router.back()}
    />
  );
}
