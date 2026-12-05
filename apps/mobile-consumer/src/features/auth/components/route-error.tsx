import { useSegments, type ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";

import { ErrorState } from "@/components/error-state";
import { report, routePattern } from "@/lib/report";
import { useT } from "@/lib/i18n/useT";

/** A crash in one screen: its own error state, reported, never the app's end. */
export function RouteError({ error, retry }: ErrorBoundaryProps) {
  const t = useT();
  const route = routePattern(useSegments());
  useEffect(() => {
    report(error, { route });
  }, [error, route]);
  return <ErrorState message={t("app.error.screenFailed")} onRetry={() => void retry()} />;
}
