import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The calendars are rows of Integrations, never a page of their own
 *  (MESITA-5201); old links land there. */
export default function Route() {
  return <Redirect href="/me/integrations" />;
}
