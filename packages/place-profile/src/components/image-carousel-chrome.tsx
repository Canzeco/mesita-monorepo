"use client";

import { cn } from "../lib/cn";
import { usePlaceProfileT } from "../i18n";

export function CarouselPillDots({
  count,
  activeIdx,
  onSelect,
  label,
}: {
  count: number;
  activeIdx: number;
  /** When set, each dot is a button that pages to its photo — the only way a
   *  mouse can page a carousel whose tap zones are off (Scroll, MESITA-2105).
   *  Absent, the dots stay a passive indicator, as everywhere else. */
  onSelect?: (i: number) => void;
  label?: string;
}) {
  const t = usePlaceProfileT();
  if (onSelect) {
    // A 44px row of 24px hit areas, each drawing the same pill as below.
    return (
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-11 items-center justify-center">
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-label={t("wordPhotoOf", { name: label ?? t("wordPhoto"), number: i + 1, total: count })}
            aria-current={i === activeIdx ? "true" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(i);
            }}
            className="pointer-events-auto flex h-6 min-w-6 items-center justify-center"
          >
            <span
              className={cn(
                "h-1.5 bg-ds-paper drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)] rounded-ds-full transition-all duration-200",
                i === activeIdx ? "w-5 opacity-100" : "w-1.5 opacity-60",
              )}
            />
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center gap-ds-sm">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 rounded-ds-full bg-ds-paper drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)] transition-all duration-200",
            i === activeIdx ? "w-5 opacity-100" : "w-1.5 opacity-60",
          )}
        />
      ))}
    </div>
  );
}

export function CarouselTapZones({
  onPointerDown,
  onPointerUpLeft,
  onPointerUpRight,
  onKeyLeft,
  onKeyRight,
}: {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerUpLeft: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUpRight: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onKeyLeft: () => void;
  onKeyRight: () => void;
}) {
  const t = usePlaceProfileT();
  // A pointer tap pages in onPointerUp (it can tell a tap from a swipe). A
  // click with no pointer behind it (detail 0: a keyboard's Enter or Space, a
  // screen reader's activation) pages here; a pointer's click is skipped so a
  // tap never pages twice.
  const onClick =
    (activate: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (e.detail !== 0) return;
      activate();
    };
  // Enter and Space stay on the zone, off the host's own key handlers.
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") e.stopPropagation();
  };
  return (
    <>
      <button
        type="button"
        aria-label={t("wordPreviousPhoto")}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUpLeft}
        onClick={onClick(onKeyLeft)}
        onKeyDown={onKey}
        className="absolute inset-y-0 left-0 z-10 w-1/3 cursor-default bg-transparent"
      />
      <button
        type="button"
        aria-label={t("wordNextPhoto")}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUpRight}
        onClick={onClick(onKeyRight)}
        onKeyDown={onKey}
        className="absolute inset-y-0 right-0 z-10 w-1/3 cursor-default bg-transparent"
      />
    </>
  );
}

export function CarouselSlideCounter({
  idx,
  count,
}: {
  idx: number;
  count: number;
}) {
  return (
    // The pill corner and the scale's 12px floor (MESITA-3379; it was a
    // rounded-full pill on the host's 10px type-meta utility).
    <div className="pointer-events-none shadow-ds-float absolute top-3 right-3 z-10 rounded-ds-md bg-ds-scrim px-2 py-0.5 text-ds-caption-1 leading-none font-semibold text-ds-on-dark backdrop-blur">
      {idx + 1} / {count}
    </div>
  );
}
