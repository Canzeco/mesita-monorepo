import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./chrome";

/** THE PHONE'S MESITA HEADER (MESITA-6847, MESITA-6921): below lg only, a
 *  white 56px band with a hairline under it (MESITA-7442, as the wide top
 *  bar; the wine band is gone): the wine M on a pale pink tile and the word
 *  Mesita in wine (a link to Discover), centred, or at the left when the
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
        "guest-web sticky top-0 z-40 flex shrink-0 items-center gap-3 border-b border-[#e9e8ee] bg-white pr-3 pl-4 text-[#940543] lg:hidden",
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
        // Wine on the link itself: `.guest-web` sets ink on the header (MESITA-6927).
        className="flex items-center gap-2 rounded-lg text-[22px] font-extrabold tracking-[-0.03em] text-[#940543] outline-none focus-visible:ring-2 focus-visible:ring-[#940543]"
        data-home-wordmark
      >
        <span className="flex size-8 items-center justify-center rounded-[9px] bg-[#fbe7ef]">
          <span aria-hidden className="size-5 bg-[#940543] [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]" />
        </span>
        Mesita
      </Link>
      {children}
    </header>
  );
}
