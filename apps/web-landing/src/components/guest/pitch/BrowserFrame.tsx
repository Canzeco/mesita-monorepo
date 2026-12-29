"use client";

import Image from "next/image";
import { useLocale } from "@/i18n/useT";
import { cn } from "@/lib/utils";

/** A BROWSER WINDOW AROUND THE REAL PORTAL (MESITA-8132), Mesita Business at
 *  a place's prepayments: as a computer draws it from `lg`, as a phone's
 *  browser draws it below. One file a width and a language,
 *  public/guest/screens/portal-<wide|narrow>-<en|es>.webp (2560 by 1800 and
 *  1170 by 1800). */
export function BrowserFrame({
  label,
  className,
}: {
  /** What a screen reader says. */
  label: string;
  className?: string;
}) {
  const language = useLocale() === "es-MX" ? "es" : "en";
  return (
    <div
      className={cn(
        "border-ds-ink/15 w-full max-w-[390px] flex-none overflow-hidden rounded-t-[14px] border border-b-0 shadow-[0_30px_70px_-24px_rgba(26,7,8,0.38)] lg:max-w-[960px]",
        className,
      )}
      data-portal
    >
      <div
        aria-hidden
        className="bg-ds-fill border-ds-ink/10 flex h-9 items-center gap-1.5 border-b px-3.5 lg:h-10"
      >
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-paper mx-auto h-5 w-1/2 rounded-full" />
        <span className="w-[42px]" />
      </div>
      <Image
        src={`/guest/screens/portal-narrow-${language}.webp`}
        alt={label}
        width={1170}
        height={1800}
        sizes="390px"
        className="block h-auto w-full lg:hidden"
      />
      <Image
        src={`/guest/screens/portal-wide-${language}.webp`}
        alt={label}
        width={2560}
        height={1800}
        sizes="960px"
        className="hidden h-auto w-full lg:block"
      />
    </div>
  );
}
