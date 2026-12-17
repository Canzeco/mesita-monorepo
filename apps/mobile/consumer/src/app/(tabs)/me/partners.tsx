import { Redirect } from "expo-router";

import { PartnersScreen } from "@/features/settings/screens/partners-screen";
import { REFERRALS_OPEN } from "@/lib/referrals-open";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  return REFERRALS_OPEN ? <PartnersScreen /> : <Redirect href="/me" />;
}
