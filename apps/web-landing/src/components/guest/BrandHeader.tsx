import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./chrome";

/** THE PHONE'S MESITA HEADER (MESITA-6847, MESITA-6921): below lg only, a
 *  wine 56px band with white words: the white M on a faint white tile and
 *  the word Mesita (a link to Discover), centred, or at the left when the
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
        "guest-web sticky top-0 z-40 flex shrink-0 items-center gap-3 bg-[#940543] pr-3 pl-4 text-white lg:hidden",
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
        className="flex items-center gap-2 rounded-lg text-[22px] font-extrabold tracking-[-0.03em] text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
        data-home-wordmark
      >
        <span className="flex size-8 items-center justify-center rounded-[9px] bg-white/15">
          <Image src="/brand/mark-white.svg" alt="" width={20} height={20} className="size-5" />
        </span>
        Mesita
      </Link>
      {children}
    </header>
  );
}
