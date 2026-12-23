import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { COMMERCE_VIEWS, placeHref, settingsHref } from "@/features/business";
import { PaymentsScreen } from "@/features/business/screens/payments-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// Commerce's sub-pages (the web's /payments/<view>, MESITA-7230). Until
// Commerce's catch-up (MESITA-7587) splits the page, each opens the whole of
// it; an unknown view opens Commerce. Ending the
// account moved to Settings › Place (MESITA-7751).
export default function Route() {
  const { placeId, view } = useLocalSearchParams<{ placeId: string; view: string }>();
  if (view === "terminate") return <Redirect href={settingsHref(placeId, "place") as Href} />;
  if (!(COMMERCE_VIEWS as readonly string[]).includes(view)) return <Redirect href={placeHref(placeId, "payments") as Href} />;
  return <PaymentsScreen placeId={placeId} />;
}
