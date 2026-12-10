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
 * sets the height, as the phone's `PlaceCardHeight` does. From `md` the
 * banner takes two of the grid's columns when there are two (one tile over
 * each column, 16px apart like the cards, 18px from lg, MESITA-6573) and
 * stretches to its row's cards; alone in a row, an invisible 16:10 photo plus
 * the facts' height holds it.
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
        className="bg-[#141414]"
        eyebrow={t("home.banner.placeEyebrow")}
        title={t("home.banner.placeTitle")}
        line={t("home.banner.placeLine")}
        icon={<Store className="h-[18px] w-[18px]" strokeWidth={2} />}
        onClick={() => openAddPlace()}
        data="place"
      />
      <Tile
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
    <li className="relative col-span-full list-none md:col-span-1 md:@[600px]:col-span-2" data-home-banner>
      <div aria-hidden className="pointer-events-none grid grid-cols-2 opacity-0 md:hidden">
        <span className="block aspect-square w-full" />
      </div>
      <div
        aria-hidden
        className="pointer-events-none hidden opacity-0 md:grid md:@[600px]:grid-cols-2 md:@[600px]:gap-x-4 lg:@[600px]:gap-x-[18px]"
      >
        <span className="flex flex-col gap-2.5">
          <span className="block aspect-[16/10] w-full" />
          <span className="block h-28" />
        </span>
      </div>
      <div className="absolute inset-0 grid grid-cols-2 gap-2 md:@[600px]:gap-4 lg:@[600px]:gap-[18px]">
        {tiles}
      </div>
    </li>
  );
}

function Tile(props: {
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
    props.className,
  );
  const body = (
    <>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 text-sm font-semibold text-white/75">{props.eyebrow}</span>
        <span className="truncate text-2xl leading-tight font-bold">{props.title}</span>
        <span className="mt-0.5 line-clamp-3 text-sm text-white/80">{props.line}</span>
      </span>
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center self-end rounded-full bg-white text-[#141414]"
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
