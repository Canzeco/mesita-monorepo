"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { PlaceActions, PlaceDetail } from "@mesita/place-profile";

import { openAppDialog } from "@/components/guest/app/open-app-dialogs";
import { appBuyHref } from "@/lib/app-site";
import { placeCapabilities } from "@/lib/capabilities";

import { PlaceFlash } from "./Dialog";
import { isGoogleMapsUrl, MapsLeaveModal } from "./MapsLeaveModal";
import { usePlaceCopy } from "./copy";
import { placeHref } from "@/lib/place-route";
import { placeContactPath, placeMenuPath } from "./place-links";
import { canShareNatively, shareOrCopy } from "./share";
import { ShareModal } from "./ShareModal";

// THE PLACE SCREEN'S BUTTONS ON THE WEB (MESITA-6437, the old guest web's
// member-place-actions.tsx, cut down hard). A visitor here never signs in:
// Share, Maps, Contact, More and a menu work on the web; Like and Reserve
// open the app modal; Buy Credits and Credits leave for that place's
// vouchers at app.mesita.ai (MESITA-8148). Claim is the fifth
// tile, always drawn (MESITA-7221); PlaceView points it at the dots menu. Bid has no button here (MESITA-7775): it is a choice inside Buy Credits, in the app. No voucher or reservation read, no Social, no Pay, no
// distance or score.

/** The tiles the web hands to the app. */

export function useGuestPlaceActions(
  place: PlaceDetail,
  /** The address the visitor opened (its slug or id), so a sub-page and a
   *  share keep the same words. */
  placeRef: string,
): { actions: PlaceActions; sheets: ReactNode } {
  const router = useRouter();
  const t = usePlaceCopy();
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

  // "Link copied" for two seconds, set in the share's callback.
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 2_000);
    return () => clearTimeout(timer);
  }, [flash]);

  // The OS share sheet where there is one; else the Share modal (MESITA-6948).
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const onShare = useCallback(() => {
    const url = new URL(placeHref(placeRef), window.location.origin).toString();
    const data = { title: place.name ?? undefined, url };
    if (!canShareNatively(data)) {
      setShareUrl(url);
      return;
    }
    void shareOrCopy(data, url).then((outcome) => {
      if (outcome === "copied") setFlash(t("linkCopied"));
      else if (outcome === "failed") setFlash(t("shareFailed"));
    });
  }, [place.name, placeRef, t]);

  // A HIDDEN PRODUCT HAS NO BUTTON HERE (MESITA-7700): the place read says
  // what is on; off, its handler is not passed, so nothing opens the app
  // modal for it. The shared place screen hides the tile itself.
  const caps = placeCapabilities(place);
  const openCredits = caps.payments
    ? () => window.location.assign(appBuyHref(place.id))
    : undefined;

  const actions: PlaceActions = {
    // No phone marks or "Opens in the Mesita app" line (MESITA-6883): an
    // app-only tap opens the Get the app modal; Like asks for the app by the
    // place's name (MESITA-6946).
    onSave: () => openAppDialog("like", place.name ?? undefined),
    saved: false,
    onContact: () => router.push(contactPath),
    onShare,
    onReserve: caps.reservations
      ? () => openAppDialog("reserve", place.name ?? undefined)
      : undefined,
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
      <ShareModal url={shareUrl} placeName={place.name ?? null} onClose={() => setShareUrl(null)} />
      <PlaceFlash text={flash} />
    </>
  );
  return { actions, sheets };
}
