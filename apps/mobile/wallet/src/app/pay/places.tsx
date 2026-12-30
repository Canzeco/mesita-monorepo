import { Redirect, useLocalSearchParams } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** AN OLD ADDRESS (MESITA-8094): Pay Bill's and Buy Credits' lists were
 *  `/pay/places?door=pay|prepay`. They are the Pay and Buy tabs now, and a
 *  link that still says this lands on them. */
export default function Route() {
  const { door } = useLocalSearchParams<{ door?: string }>();
  return <Redirect href={door === "prepay" ? "/buy" : "/pay"} />;
}
