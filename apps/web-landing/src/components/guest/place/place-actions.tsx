"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { PlaceActions, PlaceDetail } from "@mesita/place-profile";

import { openAppDialog } from "@/components/guest/app/open-app-dialogs";
import { appBuyHref } from "@/lib/app-site";

import { isGoogleMapsUrl, MapsLeaveModal } from "./MapsLeaveModal";
import { placeContactPath, placeMenuPath } from "./place-links";
import { useSharePlace } from "./use-share-place";

// THE PLACE SCREEN'S BUTTONS ON THE WEB (MESITA-6437, the old guest web's
// member-place-actions.tsx, cut down hard). A visitor here never signs in:
// Share, Maps, Contact, More and a menu work on the web; Like opens the
// app modal, and Reserve does too until Mesita Go takes it (MESITA-8275); Buy Credits and Credits leave for that place's
// vouchers at app.mesita.ai (MESITA-8148). Claim is the fifth
// tile, always drawn (MESITA-7221); PlaceView points it at the dots menu. No voucher or reservation read, no Social, no Pay, no
// distance or score.

/** The tiles the web hands to the app. */

export function useGuestPlaceActions(
  place: PlaceDetail,
  /** The address the visitor opened (its slug or id), so a sub-page and a
   *  share keep the same words. */
  placeRef: string,
): { actions: PlaceActions; sheets: ReactNode } {
  const router = useRouter();
  const contactPath = placeContactPath(placeRef);

  useEffect(() => {
    router.prefetch(contactPath);
  }, [router, contactPath]);

  // A Google Maps link asks first (MESITA-4448). Only safe schemes open:
  // tel: and mailto: hand off in place, http(s) opens a new tab, any other
  // scheme (javascript:, data:, …) does nothing.
  const [mapsAsk, setMapsAsk] = useState<string | null>(null);
  const onOpenLink = useCallback((url: string) => {
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim())?.[1]?.toLowerCase();
    if (scheme === "tel" || scheme === "mailto") {
      window.location.href = url;
      return;
    }
    if (scheme !== "http" && scheme !== "https") return;
    if (isGoogleMapsUrl(url)) {
      setMapsAsk(url);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  const { onShare, sheet: shareSheet } = useSharePlace(place.name ?? null, placeRef);

  const openCredits = () => window.location.assign(appBuyHref(place.id));

  const actions: PlaceActions = {
    // No phone marks or "Opens in the Mesita app" line (MESITA-6883): an
    // app-only tap opens the Get the app modal; Like asks for the app by the
    // place's name (MESITA-6946).
    onSave: () => openAppDialog("like", place.name ?? undefined),
    saved: false,
    onContact: () => router.push(contactPath),
    onShare,
    onReserve: () => openAppDialog("reserve", place.name ?? undefined, place.id),
    onOpenMenu: (item) => {
      const index = place.products.menu.findIndex((m) => m.name === item.name && m.url === item.url);
      if (index < 0) return;
      router.push(placeMenuPath(placeRef, index));
    },
    onOpenLink,
    onOpenRewards: openCredits,
    onOpenCredits: openCredits,
  };

  const sheets = (
    <>
      <MapsLeaveModal url={mapsAsk} placeName={place.name ?? null} onClose={() => setMapsAsk(null)} />
      {shareSheet}
    </>
  );
  return { actions, sheets };
}
