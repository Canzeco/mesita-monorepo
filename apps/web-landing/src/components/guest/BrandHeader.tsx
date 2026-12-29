import type { ReactNode } from "react";
import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./chrome";

/** THE PHONE'S MESITA HEADER (MESITA-6847, MESITA-6921): below lg only, a
 *  56px `ink` band (MESITA-7442, as the wide top bar; the design
 *  system's WebNav colours, MESITA-7625): the word "mesita." alone
 *  (MESITA-8127), a link to Discover, centred, or at the left when the page
 *  puts its own control at the right (Discover: the city button).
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
        aria-label="Mesita"
        className="flex h-11 items-center rounded-ds-sm outline-none focus-visible:ring-2 focus-visible:ring-ds-pink-200"
        data-home-wordmark
      >
        <Wordmark />
      </Link>
      {children}
    </header>
  );
}
