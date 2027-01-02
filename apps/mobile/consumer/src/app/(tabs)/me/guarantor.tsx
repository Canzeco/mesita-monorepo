import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The guarantor is gone (MESITA-8238); old links land on Me. */
export default function Route() {
  return <Redirect href="/me" />;
}
