"use client";

import {
  CalendarCheck,
  Camera,
  Check,
  Clock,
  MapPin,
  Star,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

// THE PLACE'S PAGE FILLS IN (MESITA-8142; designs/add-place-wait): a card of
// the page being added, with its real name and photo. Six round icons float
// around it and drop one by one into their slots: photo, reviews, hours, menu,
// map and Reserve. It rests, shines once and starts again. CSS only; still and
// finished for a visitor who asks for reduced motion, and once it is ready.

const LOOP_S = 14;
const at = (seconds: number) => `${((seconds / LOOP_S) * 100).toFixed(2)}%`;

/** The scene is 390 x 320, with the card in the middle. */
const CARD = { x: 95, y: 30, w: 200, h: 262 };

/** The icon, its resting centre in the scene, and its slot in the card. */
const PIECES: {
  Icon: LucideIcon;
  from: [number, number];
  slot: [number, number, number, number];
  round: string;
}[] = [
  {
    Icon: Camera,
    from: [46, 82],
    slot: [0, 0, 200, 98],
    round: "22px 22px 0 0",
  },
  { Icon: Star, from: [346, 96], slot: [12, 132, 84, 24], round: "12px" },
  { Icon: Clock, from: [36, 174], slot: [104, 132, 84, 24], round: "12px" },
  { Icon: Utensils, from: [354, 190], slot: [12, 164, 176, 30], round: "8px" },
  { Icon: MapPin, from: [60, 262], slot: [12, 202, 176, 20], round: "8px" },
  {
    Icon: CalendarCheck,
    from: [332, 276],
    slot: [12, 230, 176, 24],
    round: "12px",
  },
];

const leaves = (i: number) => 0.7 + i * 1.85;
const lands = (i: number) => leaves(i) + 0.85;

/** One piece: it flies on an arc (x and y ease apart), the slot fills, and a
 *  pink ring opens where it landed. */
function motion(i: number): string {
  const { from, slot } = PIECES[i]!;
  const dx = CARD.x + slot[0] + slot[2] / 2 - from[0];
  const dy = CARD.y + slot[1] + slot[3] / 2 - from[1];
  const go = at(leaves(i));
  const land = lands(i);
  // The photo is wiped in from its foot; the others grow.
  const photo = i === 0;
  const empty = photo ? "clip-path: inset(100% 0 0 0)" : "transform: scale(.6)";
  const full = photo ? "clip-path: inset(0)" : "transform: scale(1.05)";
  const rest = photo ? "clip-path: inset(0)" : "transform: none";
  const grow = photo ? 0.9 : 0.32;
  return `
@keyframes page-x-${i} {
  0%, ${go} { transform: none; opacity: 1; animation-timing-function: cubic-bezier(.55,0,.85,.45); }
  ${at(land)} { transform: translateX(${dx}px); opacity: 1; }
  ${at(land + 0.12)}, 96.2% { transform: translateX(${dx}px); opacity: 0; }
  96.3% { transform: none; opacity: 0; }
  100% { transform: none; opacity: 1; }
}
@keyframes page-y-${i} {
  0%, ${go} { transform: none; animation-timing-function: cubic-bezier(.15,.55,.45,1); }
  ${at(land)}, 96.2% { transform: translateY(${dy}px) scale(.42); }
  96.3%, 100% { transform: none; }
}
@keyframes page-slot-${i} {
  0%, ${at(land - 0.08)} { opacity: 0; ${empty}; animation-timing-function: cubic-bezier(.2,.8,.3,1); }
  ${at(land + grow)} { opacity: 1; ${full}; }
  ${at(land + grow + 0.25)}, 96% { opacity: 1; ${rest}; }
  99%, 100% { opacity: 0; ${rest}; }
}
@keyframes page-ring-${i} {
  0%, ${at(land - 0.05)} { opacity: 0; box-shadow: 0 0 0 0 var(--ds-pink-500); }
  ${at(land)} { opacity: .55; box-shadow: 0 0 0 0 var(--ds-pink-500); }
  ${at(land + 0.8)}, 100% { opacity: 0; box-shadow: 0 0 0 14px var(--ds-pink-500); }
}`;
}

const each = (css: (i: number) => string) =>
  PIECES.map((_, i) => css(i)).join("\n");

const MOTION = `
${each(motion)}
@keyframes page-nod {
  0% { transform: none; }
  ${each((i) => `${at(lands(i) - 0.02)} { transform: none; } ${at(lands(i) + 0.12)} { transform: translateY(3px) scale(.992); } ${at(lands(i) + 0.5)} { transform: none; }`)}
  ${at(12.1)} { transform: none; }
  ${at(12.7)} { transform: translateY(-6px); }
  ${at(13.3)}, 100% { transform: none; }
}
@keyframes page-shine { 0%, ${at(12)} { transform: translateX(-160px) skewX(-18deg); } ${at(13)}, 100% { transform: translateX(300px) skewX(-18deg); } }
@keyframes page-float { from { transform: translateY(-4px); } to { transform: translateY(5px); } }
@keyframes page-halo { from { transform: scale(.72); opacity: .9; } to { transform: scale(1.55); opacity: 0; } }
@keyframes page-pop { 0% { transform: scale(0); } 60% { transform: scale(1.15); } 100% { transform: none; } }
@keyframes page-burst { from { transform: scale(.4); opacity: .7; } to { transform: scale(2.4); opacity: 0; } }
@media (prefers-reduced-motion: no-preference) {
${each(
  (
    i,
  ) => `  [data-page-builds="live"] [data-x="${i}"] { animation: page-x-${i} ${LOOP_S}s infinite; }
  [data-page-builds="live"] [data-y="${i}"] { animation: page-y-${i} ${LOOP_S}s infinite; }
  [data-page-builds="live"] [data-slot="${i}"] { animation: page-slot-${i} ${LOOP_S}s infinite; }
  [data-page-builds="live"] [data-ring="${i}"] { animation: page-ring-${i} ${LOOP_S}s infinite; }
  [data-page-builds="live"] [data-float="${i}"] { animation: page-float ${(3.4 + i * 0.35).toFixed(2)}s ease-in-out ${(-i * 0.9).toFixed(1)}s infinite alternate; }`,
)}
  [data-page-builds="live"] [data-card] { animation: page-nod ${LOOP_S}s ease-out infinite; }
  [data-page-builds="live"] [data-shine] { animation: page-shine ${LOOP_S}s ease-in-out infinite; }
  [data-page-builds="live"] [data-halo] { animation: page-halo 4.8s ease-out infinite; }
  [data-page-builds="live"] [data-halo="late"] { animation-delay: -2.4s; }
  [data-page-pop] { animation: page-pop .5s ease-out .15s backwards; }
  [data-page-burst] { animation: page-burst .9s ease-out .2s both; }
}
@media (prefers-reduced-motion: reduce) {
  [data-page-builds] [data-x] { display: none; }
}`;

const PILL =
  "flex h-full items-center justify-center gap-1 text-ds-caption-2 font-semibold";

/** A plate with something on it. The food wears the system's own colours. */
function Dish({ children }: { children: ReactNode }) {
  return (
    <span className="bg-ds-pink-100 flex flex-1 items-center justify-center rounded-ds-sm">
      <svg width="26" height="26" viewBox="0 0 26 26" className="block">
        <circle cx="13" cy="13" r="11.5" className="fill-ds-paper" />
        <circle
          cx="13"
          cy="13"
          r="8.5"
          fill="none"
          className="stroke-ds-fill-strong"
        />
        {children}
      </svg>
    </span>
  );
}

export function PageBuilds({
  name,
  photo,
  onPhotoError,
  ready,
}: {
  name: string;
  photo: string | null;
  onPhotoError: () => void;
  ready: boolean;
}) {
  const t = useT();
  const fills: ReactNode[] = [
    photo ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photo}
        alt=""
        onError={onPhotoError}
        className="block h-full w-full object-cover"
      />
    ) : (
      <span className="bg-ds-pink-950 text-ds-pink-200 flex h-full items-center justify-center">
        <MapPin className="size-7" strokeWidth={2} />
      </span>
    ),
    <span key="reviews" className={cn(PILL, "bg-ds-pink-50 text-ds-pink-700")}>
      <Star className="size-3" strokeWidth={2.5} />
      {t("guest.addPlace.card.reviews")}
    </span>,
    <span key="hours" className={cn(PILL, "bg-ds-pink-50 text-ds-pink-700")}>
      <Clock className="size-3" strokeWidth={2.5} />
      {t("guest.addPlace.card.hours")}
    </span>,
    <span key="menu" className="flex h-full gap-2">
      <Dish>
        <circle cx="13" cy="13" r="6" className="fill-ds-status-amber-ink" />
        <path
          d="M13 10.5c-1.3-1.5-3.6-.4-3.2 1.5.3 1.4 1.8 2.3 3.2 3.5 1.4-1.2 2.9-2.1 3.2-3.5.4-1.9-1.9-3-3.2-1.5z"
          className="fill-ds-status-amber"
        />
      </Dish>
      <Dish>
        <path d="M8 11c1-4 5-5 8-3s4 5 2 8-6 4-8 2-3-4-2-7z" className="fill-ds-status-amber" />
        <circle cx="13.5" cy="12.5" r="3" className="fill-ds-premier-gold" />
      </Dish>
      <Dish>
        <path d="M7 17l11-7v7z" className="fill-ds-pink-500" />
        <path d="M7 17l11-3.5V17z" className="fill-ds-pink-200" />
      </Dish>
    </span>,
    <svg
      key="map"
      width="176"
      height="20"
      viewBox="0 0 176 20"
      className="block"
    >
      <rect width="176" height="20" className="fill-ds-fill" />
      <path
        d="M0 14 60 6l116 9"
        strokeWidth="5"
        fill="none"
        className="stroke-ds-paper"
      />
      <path
        d="M38 0 52 20M118 0l-10 20"
        strokeWidth="4"
        className="stroke-ds-paper"
      />
      <rect x="124" y="0" width="34" height="8" rx="2" className="fill-ds-map-park" />
      <circle
        cx="84"
        cy="9"
        r="5.5"
        strokeWidth="2"
        className="fill-ds-pink-500 stroke-ds-paper"
      />
    </svg>,
    <span key="reserve" className={cn(PILL, "bg-ds-tint text-ds-on-tint")}>
      {t("guest.addPlace.card.reserve")}
    </span>,
  ];

  return (
    <div
      aria-hidden
      className="bg-ds-pink-50 flex h-[320px] shrink-0 justify-center overflow-hidden [@media(max-height:480px)]:hidden"
      data-page-builds={ready ? "ready" : "live"}
    >
      <style>{MOTION}</style>
      <div className="relative h-[320px] w-[390px] shrink-0 max-[374px]:scale-[0.84]">
        <span
          data-halo=""
          className="bg-ds-pink-100 absolute top-[41px] left-[75px] size-[240px] rounded-full"
        />
        {ready ? null : (
          <span
            data-halo="late"
            className="bg-ds-pink-100 absolute top-[41px] left-[75px] size-[240px] rounded-full"
          />
        )}
        <div
          data-card
          className="rounded-ds-xl bg-ds-paper shadow-ds-float absolute"
          style={{ left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h }}
        >
          {PIECES.map(({ slot: [left, top, width, height], round }, i) => {
            const box = { left, top, width, height, borderRadius: round };
            return (
              <div key={i}>
                <span className="bg-ds-fill absolute" style={box} />
                <span
                  data-ring={i}
                  className="absolute opacity-0"
                  style={box}
                />
                <div
                  data-slot={i}
                  className="absolute overflow-hidden"
                  style={box}
                >
                  {fills[i]}
                </div>
              </div>
            );
          })}
          <span className="text-ds-ink absolute top-[107px] right-3 left-3 truncate text-ds-subhead font-bold">
            {name}
          </span>
          <div className="rounded-ds-xl absolute inset-0 overflow-hidden">
            <span
              data-shine
              className="via-ds-paper/75 absolute -top-5 left-0 h-[310px] w-[70px] bg-gradient-to-r from-transparent to-transparent"
              style={{ transform: "translateX(-160px)" }}
            />
          </div>
        </div>
        {ready ? (
          <>
            <span
              data-page-burst
              className="bg-ds-pink-500 absolute size-14 rounded-full opacity-0"
              style={{ left: CARD.x + CARD.w - 32, top: CARD.y - 24 }}
            />
            <span
              data-page-pop
              className="border-ds-pink-50 bg-ds-tint text-ds-on-tint absolute flex size-14 items-center justify-center rounded-full border-4"
              style={{ left: CARD.x + CARD.w - 32, top: CARD.y - 24 }}
            >
              <Check className="size-[26px]" strokeWidth={3} />
            </span>
          </>
        ) : (
          PIECES.map(({ Icon, from: [x, y] }, i) => (
            <div
              key={i}
              data-x={i}
              className="absolute"
              style={{ left: x - 24, top: y - 24 }}
            >
              <div data-y={i}>
                <span
                  data-float={i}
                  className="bg-ds-paper text-ds-pink-600 shadow-ds-card flex size-12 items-center justify-center rounded-full"
                >
                  <Icon className="size-[22px]" strokeWidth={2.25} />
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
