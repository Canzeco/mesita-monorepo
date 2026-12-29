import { Redirect } from "expo-router";

import { DISCOVERY_IN_BAR } from "@/features/auth";

import SearchRoute from "../me/discovery/search";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** `/search`: the Search tab while Discovery is in the bar; else an old link,
 *  which opens Search inside Me's Discovery (MESITA-8122). */
export default DISCOVERY_IN_BAR ? SearchRoute : ToDiscovery;

function ToDiscovery() {
  return <Redirect href="/me/discovery/search" />;
}
