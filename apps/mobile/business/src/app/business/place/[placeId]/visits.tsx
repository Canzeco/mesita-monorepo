import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { placeHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

// An old address, kept for old links (MESITA-7750): Visits is Bills, with the
// same ?id= and ?customer=.
export default function Route() {
  const { placeId, id, customer } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string }>();
  const query = Object.entries({ id, customer }).flatMap(([k, v]) => (v ? [`${k}=${encodeURIComponent(v)}`] : [])).join("&");
  return <Redirect href={`${placeHref(placeId, "bills")}${query ? `?${query}` : ""}` as Href} />;
}
