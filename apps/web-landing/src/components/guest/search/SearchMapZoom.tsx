"use client";

import { Minus, Plus } from "lucide-react";
import { useMap } from "@vis.gl/react-google-maps";

import { useT } from "@/i18n/useT";
import { readViewportBox } from "./search-map-camera";
import { openingCenter, viewportSight } from "./search-utils";

/** The zoom buttons at the map's foot, over Google's terms, from md; a phone pinches. The
 *  visitor's own move, so the map reloads after it like after a wheel. */
export function SearchMapZoom() {
  const t = useT();
  const map = useMap();
  const by = (step: number) => {
    const zoom = map?.getZoom();
    const box = map ? readViewportBox(map) : null;
    if (!map || typeof zoom !== "number" || !box) return;
    // Around the clear window's middle: around the map's own, the panel's
    // width pushed the places off the screen.
    const at = viewportSight(box);
    if (!map.getDiv()) return;
    const { width, height } = map.getDiv().getBoundingClientRect();
    const next = Math.min(21, Math.max(2, Math.round(zoom) + step));
    map.moveCamera({
      center: openingCenter(at, next, width, height),
      zoom: next,
    });
  };
  const button =
    "text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink flex size-11 cursor-pointer items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-inset";
  return (
    <div className="bg-ds-paper shadow-ds-float rounded-ds-lg divide-ds-separator pointer-events-auto absolute right-4 bottom-8 hidden flex-col divide-y overflow-hidden md:flex">
      <button
        type="button"
        onClick={() => by(1)}
        aria-label={t("guest.search.zoomIn")}
        className={button}
      >
        <Plus aria-hidden className="size-[18px]" strokeWidth={2.4} />
      </button>
      <button
        type="button"
        onClick={() => by(-1)}
        aria-label={t("guest.search.zoomOut")}
        className={button}
      >
        <Minus aria-hidden className="size-[18px]" strokeWidth={2.4} />
      </button>
    </div>
  );
}
