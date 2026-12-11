"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Store } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { openAddPlace } from "../add/open-add-place";

/**
 * THE ONE BANNER THAT CLOSES EACH HOME BATCH (MESITA-6556, the web's copy of
 * the phone's `HomeBanner`, MESITA-6533; Pato: "only one banner for both to
 * add place and for referrals"). Two tiles side by side, 8px apart, 22px
 * corners, 16px inside, together exactly a place card's height:
 * - ink **Your place** opens Add a place (`AddPlaceDialog`, MESITA-6500:
 *   sign in, find the place to open or upgrade it, or add it);
 * - pink **Earn 50%** opens `/app`: Referrals live in the app's Me, and the
 *   guest web has no Referrals of its own.
 * No add price here; the dialog shows it.
 *
 * THE HEIGHT. Below `md` the list is the phone's rows (`PhoneRowCard`: a
 * photo square beside the facts), so an invisible square in the left half
 * sets the height, as the phone's `PlaceCardHeight` does. From `md`
 * (MESITA-6611's canvas) the pair spans the whole grid, the cards' left and
 * right edges: two tiles of 320px or more side by side (stacked when the
 * column is narrower), 24px apart, at least 180px tall, 28px inside, the
 * title 32px, a 48px round icon.
 *
 * `inFeed` is Social's look (MESITA-6610): the feed is a list of one-line
 * rows, not the grid, so the pair sits 16px in at a fixed 176px (the phone
 * row's height at a 375px window), at most 640px wide.
 */
export function HomeBanner({ inFeed = false }: { inFeed?: boolean }) {
  const t = useT();
  const tiles = (
    <>
      <Tile
        big={!inFeed}
        className="bg-[#141414]"
        eyebrow={t("home.banner.placeEyebrow")}
        title={t("home.banner.placeTitle")}
        line={t("home.banner.placeLine")}
        icon={<Store className="h-[18px] w-[18px]" strokeWidth={2} />}
        onClick={() => openAddPlace()}
        data="place"
      />
      <Tile
        big={!inFeed}
        className="bg-[var(--brand-pink-600)]"
        eyebrow={t("home.banner.refEyebrow")}
        title={t("home.banner.refTitle")}
        line={t("home.banner.refLine")}
        icon={<ArrowRight className="h-[18px] w-[18px]" strokeWidth={2} />}
        href="/app"
        data="referrals"
      />
    </>
  );
  if (inFeed)
    return (
      <li className="list-none px-4 py-3" data-home-banner>
        <div className="grid h-44 max-w-[640px] grid-cols-2 gap-2">{tiles}</div>
      </li>
    );
  return (
    <li className="relative col-span-full list-none" data-home-banner>
      <div aria-hidden className="pointer-events-none grid grid-cols-2 opacity-0 md:hidden">
        <span className="block aspect-square w-full" />
      </div>
      <div className="absolute inset-0 grid grid-cols-2 gap-2 md:relative md:inset-auto md:grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] md:gap-6">
        {tiles}
      </div>
    </li>
  );
}

function Tile(props: {
  /** Home's wide grid (MESITA-6611): from md the canvas's larger tile. */
  big?: boolean;
  className: string;
  eyebrow: string;
  title: string;
  line: string;
  icon: ReactNode;
  data: string;
  onClick?: () => void;
  href?: string;
}) {
  const box = cn(
    "focus-visible:ring-primary flex min-w-0 flex-col justify-between overflow-hidden rounded-[22px] p-4 text-left text-white transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.97]",
    props.big &&
      "md:min-h-[180px] md:flex-row md:items-end md:justify-between md:gap-4 md:p-7 md:active:scale-[0.99]",
    props.className,
  );
  const big = props.big;
  const body = (
    <>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={cn("line-clamp-2 text-sm font-semibold text-white/75", big && "md:text-[15px]")}>
          {props.eyebrow}
        </span>
        <span
          className={cn(
            "truncate text-2xl leading-tight font-bold",
            big && "md:mt-1.5 md:text-[32px] md:font-extrabold md:tracking-[-0.02em]",
          )}
        >
          {props.title}
        </span>
        <span className={cn("mt-0.5 line-clamp-3 text-sm text-white/80", big && "md:mt-1.5 md:text-base")}>
          {props.line}
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center self-end rounded-full bg-white text-[#141414]",
          big && "md:h-12 md:w-12",
        )}
      >
        {props.icon}
      </span>
    </>
  );
  const label = `${props.title}. ${props.line}`;
  if (props.href)
    return (
      <Link href={props.href} aria-label={label} className={box} data-home-banner-tile={props.data}>
        {body}
      </Link>
    );
  return (
    <button type="button" onClick={props.onClick} aria-label={label} className={box} data-home-banner-tile={props.data}>
      {body}
    </button>
  );
}
