"use client";

// THE LOADING VEIL AND THE FAILURE REPORT (split from SearchMap.tsx,
// MESITA-7057).

import { useEffect } from "react";
import {
  APILoadingStatus,
  useApiLoadingStatus,
} from "@vis.gl/react-google-maps";
import { MapVeil } from "./search-catalog-overlays";

// Green skeleton veil that hides the blank canvas until tiles paint — the
// same MapVeil search/loading.tsx draws, so the route's skeleton hands over
// without a move (MESITA-2701). Renders nothing once the SDK reports a load
// failure — an error state must never sit under an eternal skeleton.
// IT ALWAYS LIFTS (MESITA-4814): a reused map may not report its tiles again,
// so 1.5s after the SDK is up it goes; the canvas under it is green too.
export function MapLoadingVeil({ onGiveUp }: { onGiveUp: () => void }) {
  const status = useApiLoadingStatus();
  useEffect(() => {
    if (status !== APILoadingStatus.LOADED) return;
    const t = setTimeout(onGiveUp, 1500);
    return () => clearTimeout(t);
  }, [status, onGiveUp]);
  if (
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE
  ) {
    return null;
  }
  return <MapVeil />;
}

export function MapFailureReporter({ onFailed }: { onFailed?: () => void }) {
  const status = useApiLoadingStatus();
  const failed =
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE;
  useEffect(() => {
    if (failed) onFailed?.();
  }, [failed, onFailed]);
  return null;
}
