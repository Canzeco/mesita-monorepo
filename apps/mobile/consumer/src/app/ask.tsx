import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Memo, the AI chat, lived here until MESITA-8237. An old link opens Search. */
export default function Route() {
  return <Redirect href="/search" />;
}
