import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT, HOME_WORDMARK_CLASS } from "./chrome";

// The phone's header (MESITA-6435), imported from the old guest web's
// ModeTabs.tsx BrandHeader (MESITA-2470): one 56px row, the word "Mesita"
// with its Beta tag on the left; dark since MESITA-6502. The guest web
// puts Get the app on the right, where Home's location box was.

/** The band: dark (MESITA-6502, `.guest-dark`: ink, the word "Mesita" in
 *  paper), sticky. */
export const BRAND_HEADER_CLASS =
  "guest-web guest-dark border-border bg-card text-foreground sticky top-0 z-20 shrink-0 border-b";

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

/** The dark band with the word "Mesita", then the page's own control. */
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

/** THE PHONE'S MESITA HEADER (MESITA-6847, Pato 2026-12-13: "use mesita
 *  header on top of discover … same for create"): below md only, a wine
 *  56px band (white until MESITA-6921, Pato: "add mesita header … but red") with the side menu's top, the wine M tile and the word Mesita
 *  (a link to Discover), then the page's own control at the right (Discover:
 *  the city button). Sticky by default; a page that lays it over a photo
 *  passes its own position in `className`. */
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
        "guest-web sticky top-0 z-40 flex shrink-0 items-center gap-3 bg-[#940543] pr-3 pl-4 text-white md:hidden",
        // Centred (MESITA-6927, Pato: "header text white, and centralized");
        // with a control at the right (Discover's city), the mark stays left.
        children ? "justify-between" : "justify-center",
        HEADER_BAND_HEIGHT,
        className,
      )}
      data-phone-mesita-header
    >
      <Link
        href="/"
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
