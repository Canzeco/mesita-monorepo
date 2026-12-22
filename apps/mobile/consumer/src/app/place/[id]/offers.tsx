import { Redirect, useLocalSearchParams } from "expo-router";

import { OffersScreen } from "@/features/place/screens/offers-screen";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  // `pick` is the web's name for the asked voucher (an old
  // /place/<id>/offers/<voucher> link, MESITA-6292); `key` the app's own.
  const { id, key, pick } = useLocalSearchParams<{ id: string; key?: string; pick?: string }>();
  const asked = typeof key === "string" ? key : typeof pick === "string" ? pick : "";
  // MESITA-7700: Payments off, no Buy Credits; the place itself.
  if (!useCapabilities().payments) return <Redirect href={{ pathname: "/place/[id]", params: { id: typeof id === "string" ? id : "" } }} />;
  return <OffersScreen id={typeof id === "string" ? id : ""} offerKey={asked} />;
}
