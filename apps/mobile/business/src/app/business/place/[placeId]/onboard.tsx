import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { placeHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

// No Onboard page since MESITA-6371 (the web's MESITA-6353): Payments shows
// the onboarding steps until the place is onboarded. This address stays for
// old links and opens Payments.
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <Redirect href={placeHref(placeId, "payments") as Href} />;
}
