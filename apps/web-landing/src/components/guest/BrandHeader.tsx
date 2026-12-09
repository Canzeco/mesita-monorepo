import type { ReactNode } from "react";
import Link from "next/link";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT, HOME_WORDMARK_CLASS } from "./chrome";

// The phone's header (MESITA-6435), imported from the old guest web's
// ModeTabs.tsx BrandHeader (MESITA-2470): one 56px white row, the word
// "Mesita" with its Beta tag on the left, a hairline under it. The guest web
// puts Get the app on the right, where Home's location box was.

/** The band: white, sticky, a hairline under it. */
export const BRAND_HEADER_CLASS =
  "guest-web border-border bg-card text-foreground sticky top-0 z-20 shrink-0 border-b";

/** The written word "Mesita" with its Beta tag; a screen reader hears
 *  "Mesita Beta". A link Home. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn(HOME_WORDMARK_CLASS, className)} data-home-wordmark>
      <span aria-hidden="true">
        Mesita
        <MesitaBetaTag />
      </span>
      <span className="sr-only">Mesita Beta</span>
    </Link>
  );
}

/** The white band with the word "Mesita", then the page's own control. */
export function BrandHeader({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn(BRAND_HEADER_CLASS, className)}>
      <div
        className={cn(HEADER_BAND_HEIGHT, "flex items-center justify-between gap-3 pr-2 pl-4")}
        data-home-header
      >
        <Wordmark />
        {children}
      </div>
    </header>
  );
}
