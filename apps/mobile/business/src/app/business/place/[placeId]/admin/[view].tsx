import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { ADMIN_VIEWS, placeHref } from "@/features/business";
import { AdminScreen } from "@/features/business/screens/admin-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// Admin's sub-pages (the web's /admin/<view>, MESITA-7260). Until Admin's
// catch-up (MESITA-7588) splits the page, each opens the whole of it; an
// unknown view opens Admin.
export default function Route() {
  const { placeId, view } = useLocalSearchParams<{ placeId: string; view: string }>();
  if (!(ADMIN_VIEWS as readonly string[]).includes(view)) return <Redirect href={placeHref(placeId, "admin") as Href} />;
  return <AdminScreen placeId={placeId} />;
}
