"use client";

import Link from "next/link";
import { ChevronRight, CirclePlus } from "lucide-react";

import { routeHref } from "@/components/guest/routes";
import { useT } from "@/i18n/useT";

/** THE CREATE BAR (MESITA-6880, Pato 2026-12-13: "create a place must be a
 *  bar on top … not own page, it must go inside discover"): one ink strip
 *  on top of Discover, "Create a place", opening /create, a page inside
 *  Discover. Create is no longer a tab. */
export function CreateBar() {
  const t = useT();
  return (
    <Link
      href={routeHref("create")}
      className="flex h-11 shrink-0 items-center gap-2.5 bg-[#141414] px-4 text-sm font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset md:px-8"
      data-discover-create-bar
    >
      <CirclePlus className="size-[18px]" strokeWidth={2.2} aria-hidden />
      <span className="flex-1">{t("guest.nav.addAPlace")}</span>
      <ChevronRight className="size-[18px] opacity-70" strokeWidth={2.2} aria-hidden />
    </Link>
  );
}
