import { Redirect, useLocalSearchParams } from "expo-router";

import { OffersScreen } from "@/features/place/screens/offers-screen";

import { useCapabilities } from "@/features/auth";
import { useTakesBids } from "@/features/pay";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  // `pick` is the old links' name for the asked voucher (an old
  // /place/<id>/offers/<voucher> link, MESITA-6292); `key` the app's own.
  const { id, key, pick } = useLocalSearchParams<{ id: string; key?: string; pick?: string }>();
  const asked = typeof key === "string" ? key : typeof pick === "string" ? pick : "";
  const placeId = typeof id === "string" ? id : "";
  const payments = useCapabilities().payments;
  const takesBids = useTakesBids(placeId);
  // MESITA-7700: Payments off, no Buy Credits; the place itself.
  if (!payments) return <Redirect href={{ pathname: "/place/[id]", params: { id: placeId } }} />;
  return <OffersScreen id={placeId} offerKey={asked} takesBids={takesBids} />;
}
