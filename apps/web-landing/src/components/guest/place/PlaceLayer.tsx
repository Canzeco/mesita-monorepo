"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useInSlideOver } from "../overlay/SlideOverShell";

// WHERE A PLACE SCREEN SITS (MESITA-6437). Below lg it is a full screen of
// its own, over the shell, whose header is under it, and the
// screen's Back leaves. From lg it fills the box it is given: the right
// column, which scrolls on its own, or the page.
//
// ON A TABLET, INSIDE THE SLIDE-OVER (MESITA-6442), it fills the panel
// instead (overlay/SlideOverShell.tsx), so the rail and the dimmed feed stay
// beside it. A place screen outside a slide-over (a pasted Contact address)
// stays a full screen on a tablet too, and from lg it is at least as tall as
// the window under the menu (4rem), so its ground does not stop half way.
const PLACE_LAYER_CLASS =
  "guest-web bg-background fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden lg:static lg:inset-auto lg:z-auto lg:h-full lg:flex-1";

const PAGE_CLASS = "lg:min-h-[calc(100dvh-4rem)]";

const IN_SLIDE_OVER_CLASS = "md:static md:inset-auto md:z-auto md:h-full md:flex-1";

export function PlaceLayer({ children, className }: { children: ReactNode; className?: string }) {
  const inSlideOver = useInSlideOver();
  return <div className={cn(PLACE_LAYER_CLASS, inSlideOver ? IN_SLIDE_OVER_CLASS : PAGE_CLASS, className)}>{children}</div>;
}
