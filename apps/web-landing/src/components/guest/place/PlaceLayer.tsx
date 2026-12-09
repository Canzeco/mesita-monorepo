"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useInSlideOver } from "../overlay/SlideOverShell";

// WHERE A PLACE SCREEN SITS (MESITA-6437). Below lg it is a full screen of
// its own, over the shell: the bottom bar is under it, so it hides, and the
// screen's Back leaves. From lg it fills the box it is given: the right
// column, which scrolls on its own, or the page.
//
// ON A TABLET, INSIDE THE SLIDE-OVER (MESITA-6442), it fills the panel
// instead (overlay/SlideOverShell.tsx), so the rail and the dimmed feed stay
// beside it. A place screen outside a slide-over (a pasted Contact address)
// stays a full screen on a tablet too.
export const PLACE_LAYER_CLASS =
  "guest-web bg-background fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden lg:static lg:inset-auto lg:z-auto lg:h-full lg:flex-1";

const IN_SLIDE_OVER_CLASS = "md:max-lg:static md:max-lg:inset-auto md:max-lg:z-auto md:max-lg:h-full md:max-lg:flex-1";

export function PlaceLayer({ children, className }: { children: ReactNode; className?: string }) {
  const inSlideOver = useInSlideOver();
  return <div className={cn(PLACE_LAYER_CLASS, inSlideOver && IN_SLIDE_OVER_CLASS, className)}>{children}</div>;
}
