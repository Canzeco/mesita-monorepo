"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

import { placeHref } from "@/lib/place-route";

import { usePlaceCopy } from "./copy";
import { PlaceFlash } from "./Dialog";
import { canShareNatively, shareOrCopy } from "./share";
import { ShareModal } from "./ShareModal";

/** SHARE A PLACE: the OS share sheet where there is one, else the Share modal
 *  (MESITA-6948). The place's page and the Guide's open row share it.
 *  `placeRef`: the slug or id its address is written with. */
export function useSharePlace(
  name: string | null,
  placeRef: string,
): { onShare: () => void; sheet: ReactNode } {
  const t = usePlaceCopy();
  // "Link copied" for two seconds, set in the share's callback.
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 2_000);
    return () => clearTimeout(timer);
  }, [flash]);

  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const onShare = useCallback(() => {
    const url = new URL(placeHref(placeRef), window.location.origin).toString();
    const data = { title: name ?? undefined, url };
    if (!canShareNatively(data)) {
      setShareUrl(url);
      return;
    }
    void shareOrCopy(data, url).then((outcome) => {
      if (outcome === "copied") setFlash(t("linkCopied"));
      else if (outcome === "failed") setFlash(t("shareFailed"));
    });
  }, [name, placeRef, t]);

  const sheet = (
    <>
      <ShareModal url={shareUrl} placeName={name} onClose={() => setShareUrl(null)} />
      <PlaceFlash text={flash} />
    </>
  );
  return { onShare, sheet };
}
