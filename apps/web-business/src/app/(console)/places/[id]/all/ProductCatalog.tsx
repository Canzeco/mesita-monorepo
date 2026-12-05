"use client";

import type { Icon } from "@phosphor-icons/react";
import {
  BookOpenIcon,
  BroadcastIcon,
  CalculatorIcon,
  CalendarCheckIcon,
  CaretRightIcon,
  ChatCircleIcon,
  GlobeIcon,
  MoneyIcon,
  MonitorIcon,
  ShoppingBagIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { PLACE_TAB_META } from "@/components/shell/place-tab-meta";
import { useT } from "@/i18n/useT";
import { placeTabHref, type PlaceTab } from "@/lib/routes";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

// Every product, current and future (MESITA-3238, Pato: "call that page (All)
// ... mention current and future and divide"; a catalog since MESITA-3237, was
// Soon, MESITA-3197). A current tile is a Capabilities row of the rail, same name
// and icon, and opens its page; Views stays out as Operations (Pato,
// MESITA-3243); Reservations joined Current with the rail (MESITA-3853). A
// future tile is copy only: no links, forms, dates or sign-up, so it has no
// hover. One card of rows on a phone; tiles from `sm`, four across only from
// `2xl`, where "Reservations Management" still fits one line.
//
// The design pass (MESITA-5807): "available now" reads apart from "coming" at
// every width. A current product wears an ink glyph on the grey chip and a
// caret, because it opens; a coming one a quiet glyph in a dashed outline and
// a grey "Coming" box, and it never takes a hover. Each line and both section
// headings read from the console catalogs (`all.*`); product names stay English.
const CURRENT: PlaceTab[] = ["profile", "premier", "payments", "reservations"];

const FUTURE: Array<{ key: string; name: string; icon: Icon }> = [
  { key: "smartMenu", name: "Smart Menu", icon: BookOpenIcon },
  { key: "expressWebsite", name: "Express Website", icon: GlobeIcon },
  { key: "capital", name: "Mesita Capital", icon: MoneyIcon },
  { key: "marketingAgent", name: "Marketing Agent", icon: BroadcastIcon },
  { key: "answeringAgent", name: "Answering Agent", icon: ChatCircleIcon },
  { key: "orders", name: "Orders Management", icon: ShoppingBagIcon },
  { key: "reservationsManagement", name: "Reservations Management", icon: CalendarCheckIcon },
  { key: "crm", name: "Mesita CRM", icon: UsersThreeIcon },
  { key: "terminal", name: "Mesita Terminal", icon: CalculatorIcon },
  { key: "pos", name: "Mesita POS", icon: MonitorIcon },
];

const GRID =
  "border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border sm:grid sm:grid-cols-2 sm:gap-4 sm:divide-y-0 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent xl:grid-cols-3 2xl:grid-cols-4";

const TILE =
  "sm:border-border sm:bg-card flex h-full min-w-0 gap-3 px-4 py-4 sm:flex-col sm:gap-4 sm:rounded-2xl sm:border sm:p-6";

function SectionHead({ id, title, about, count }: { id: string; title: string; about: string; count: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h2 id={id} className="font-display flex items-baseline gap-2 text-lg font-semibold">
        {title}
        <span className="text-muted-foreground font-sans text-sm font-medium tracking-normal tabular-nums">{count}</span>
      </h2>
      <p className="text-muted-foreground text-sm">{about}</p>
    </div>
  );
}

function Glyph({ icon: Mark, coming }: { icon: Icon; coming?: boolean }) {
  return (
    <span
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-xl sm:size-11",
        coming ? "border-border text-muted-foreground border border-dashed" : "bg-muted text-foreground",
      )}
    >
      <Mark size={20} weight={coming ? "regular" : "fill"} aria-hidden />
    </span>
  );
}

export function ProductCatalog({ placeId }: { placeId: string }) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-10 pb-8">
      <section aria-labelledby="all-current" className="flex min-w-0 flex-col gap-4">
        <SectionHead id="all-current" title={t("all.currentTitle")} about={t("all.currentAbout")} count={CURRENT.length} />
        <ul className={GRID}>
          {CURRENT.map((tab) => {
            const { label, icon } = PLACE_TAB_META[tab];
            return (
              <li key={tab} className="min-w-0">
                <Link
                  href={placeTabHref(placeId, tab)}
                  className={cn(TILE, FOCUS_RING_CLASS, "group hover:bg-muted/50 sm:hover:border-foreground/20 transition")}
                >
                  <div className="flex shrink-0 items-start justify-between sm:w-full">
                    <Glyph icon={icon} />
                    <CaretRightIcon
                      size={16}
                      aria-hidden
                      className="text-muted-foreground group-hover:text-foreground hidden transition sm:block"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold break-words sm:text-base">{label}</p>
                    <p className="text-muted-foreground mt-0.5 text-sm break-words">{t(`all.current.${tab}`)}</p>
                  </div>
                  <CaretRightIcon size={16} aria-hidden className="text-muted-foreground mt-3 shrink-0 sm:hidden" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="all-future" className="flex min-w-0 flex-col gap-4">
        <SectionHead id="all-future" title={t("all.futureTitle")} about={t("all.futureAbout")} count={FUTURE.length} />
        <ul className={GRID}>
          {FUTURE.map(({ key, name, icon }) => (
            <li key={key} className={TILE}>
              <Glyph icon={icon} coming />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-semibold break-words sm:text-base">{name}</p>
                  <span className="bg-muted text-muted-foreground inline-flex items-center rounded-md px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap">
                    {t("all.coming")}
                  </span>
                </div>
                <p className="text-muted-foreground mt-1 text-sm break-words">{t(`all.future.${key}`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
