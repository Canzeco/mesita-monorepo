import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./chrome";

/** THE PHONE'S MESITA HEADER (MESITA-6847, MESITA-6921): below lg only, a
 *  56px `ink` band (MESITA-7442, as the wide top bar; the design
 *  system's WebNav colours, MESITA-7625): the white M on a faint tile and the word Mesita in white (a link
 *  to Discover), centred, or at the left when the
 *  page puts its own control at the right (Discover: the city button).
 *  Sticky by default; a page that lays it over a photo passes its own
 *  position in `className`. */
export function PhoneMesitaHeader({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "guest-web sticky top-0 z-40 flex shrink-0 items-center gap-3 bg-ds-ink pr-3 pl-4 text-ds-on-dark lg:hidden",
        // Centred (MESITA-6927); with a control at the right (Discover's
        // city), the mark stays left.
        children ? "justify-between" : "justify-center",
        HEADER_BAND_HEIGHT,
        className,
      )}
      data-phone-mesita-header
    >
      <Link
        href="/discover"
        // White on the link itself: `.guest-web` sets ink on the header (MESITA-6927).
        className="flex items-center gap-2 rounded-ds-sm text-[22px] font-extrabold tracking-[-0.03em] text-ds-on-dark outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200"
        data-home-wordmark
      >
        <span className="flex size-8 items-center justify-center rounded-ds-sm bg-white/10">
          <span aria-hidden className="size-5 bg-white [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]" />
        </span>
        Mesita
      </Link>
      {children}
    </header>
  );
}
