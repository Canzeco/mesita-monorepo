"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { PlaceActions, PlaceDetail } from "@mesita/place-profile";

import { isMesitaPlaceId } from "@/lib/place-route";
import { openAppDialog } from "@/components/guest/app/open-app-dialogs";

import { PlaceFlash } from "./Dialog";
import { isGoogleMapsUrl, MapsLeaveModal } from "./MapsLeaveModal";
import { usePlaceCopy } from "./copy";
import { placeContactPath, placeMenuPath, placePath, placeUpgradePath } from "./place-links";
import { canShareNatively, shareOrCopy } from "./share";
import { ShareModal } from "./ShareModal";

// THE PLACE SCREEN'S BUTTONS ON THE WEB (MESITA-6437, the old guest web's
// member-place-actions.tsx, cut down hard). A visitor here never signs in:
// Share, Maps, Contact, Upgrade and a menu work on the web; Like, Reserve,
// Buy Credits and Credits open the Get the app modal. Upgrade is the fifth
// tile on every Mesita place, owned or not, and a row of the dots menu too
// (MESITA-7101). Bid Credits is off the profile while bids are off. No voucher or reservation read, no Social, no Pay, no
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
    const url = new URL(placePath(placeRef), window.location.origin).toString();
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

  const actions: PlaceActions = {
    // No phone marks or "Opens in the Mesita app" line (MESITA-6883): an
    // app-only tap opens the Get the app modal; Like asks for the app by the
    // place's name (MESITA-6946).
    onSave: () => openAppDialog("like", place.name ?? undefined),
    saved: false,
    onContact: () => router.push(contactPath),
    onShare,
    onUpgrade: isMesitaPlaceId(place.id) ? () => router.push(placeUpgradePath(placeRef)) : null,
    onReserve: () => openAppDialog("reserve", place.name ?? undefined),
    onBidCredits: () => openAppDialog("discounts", place.name ?? undefined),
    // Reserve and Buy Credits are black on the guest web (MESITA-6918).
    inkButtons: true,
    onOpenMenu: (item) => {
      const index = place.products.menu.findIndex((m) => m.name === item.name && m.url === item.url);
      if (index < 0) return;
      router.push(placeMenuPath(placeRef, index));
    },
    onOpenLink,
    onOpenRewards: () => openAppDialog("discounts", place.name ?? undefined),
    onOpenCredits: () => openAppDialog("discounts", place.name ?? undefined),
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
