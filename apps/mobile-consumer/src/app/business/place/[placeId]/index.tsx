import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { placeHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <Redirect href={placeHref(placeId, "profile") as Href} />;
}
