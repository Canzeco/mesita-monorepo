import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// WHERE A PLACE SCREEN SITS (MESITA-6437). Below lg (phone, and tablet for
// now) it is a full screen of its own, over the shell: the bottom bar is
// under it, so it hides, and the screen's Back leaves. From lg it fills the
// box it is given: the right column, which scrolls on its own, or the page.
// No slide animation (the old SlideOverShell's is not ported).
export const PLACE_LAYER_CLASS =
  "guest-web bg-background fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden lg:static lg:inset-auto lg:z-auto lg:h-full lg:flex-1";

export function PlaceLayer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(PLACE_LAYER_CLASS, className)}>{children}</div>;
}
