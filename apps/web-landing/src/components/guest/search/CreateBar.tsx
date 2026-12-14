"use client";

import Link from "next/link";
import { ChevronRight, CirclePlus } from "lucide-react";

import { routeHref } from "@/components/guest/routes";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { SEARCH_BAR } from "./header-classes";

/** THE CREATE BAR (MESITA-6880; the search bar's look since MESITA-6882,
 *  Pato 2026-12-13: "be a bar kinda like the searchbar"): a second bar
 *  floating over the map right under the search field, phone and wide,
 *  "Create a place", opening /create, a page inside Discover. */
export function CreateBar() {
  const t = useT();
  return (
    <Link
      href={routeHref("create")}
      className={cn(
        SEARCH_BAR,
        "md:bg-card md:shadow-float items-center gap-2.5 px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 md:h-12 md:rounded-[12px] md:text-[15px]",
      )}
      data-discover-create-bar
    >
      <CirclePlus className="text-muted-foreground size-[18px] shrink-0" strokeWidth={2} aria-hidden />
      <span className="flex-1 truncate">{t("guest.nav.addAPlace")}</span>
      <ChevronRight className="text-muted-foreground size-[18px] shrink-0" strokeWidth={2} aria-hidden />
    </Link>
  );
}
