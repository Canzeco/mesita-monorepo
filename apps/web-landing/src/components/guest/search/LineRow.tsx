"use client";

import { Phone } from "lucide-react";

import { useT } from "@/i18n/useT";
import { MESITA_LINE_OPEN } from "@/lib/memo-open";
import { MESITA_LINE, MESITA_LINE_SHOWN } from "@/lib/mesita-line";
import { cn } from "@/lib/utils";

/** MESITA'S PHONE NUMBER ON DISCOVER (Pato, 2026-12-16, MESITA-7212): a tap
 *  dials Mesita Line, which books a table for anyone. Below md a slim strip
 *  under the header; from md the first row of the places column. */
export function LineRow({ className }: { className?: string }) {
  const t = useT();
  // Closed (MESITA-7217): no number.
  if (!MESITA_LINE_OPEN) return null;
  return (
    <a
      href={`tel:${MESITA_LINE}`}
      className={cn(
        "bg-card focus-visible:ring-primary flex shrink-0 items-center gap-3 text-[15px] leading-5 transition outline-none hover:bg-[#f7f7f7] focus-visible:ring-2",
        className,
      )}
      data-mesita-line
    >
      <span className="bg-foreground text-paper flex size-8 shrink-0 items-center justify-center rounded-full">
        <Phone className="size-4" strokeWidth={2.2} aria-hidden />
      </span>
      <span className="text-muted-foreground min-w-0 flex-1 truncate">{t("guest.search.callToBook")}</span>
      <span className="text-foreground font-bold whitespace-nowrap">{MESITA_LINE_SHOWN}</span>
    </a>
  );
}
