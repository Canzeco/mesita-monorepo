"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import { INVESTORS_HREF } from "../routes";

/** The way back to Investors, at the top of the thesis. */
export function BackToInvestors() {
  const t = useT();
  return (
    <Link
      href={INVESTORS_HREF}
      className="text-ds-muted hover:text-ds-ink focus-visible:ring-ds-ink rounded-ds-sm -ml-1 inline-flex items-center gap-1.5 py-3 pr-2 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2"
    >
      <ChevronLeft aria-hidden className="size-[18px]" strokeWidth={2.4} />
      {t("guest.apps.investors.essay.back")}
    </Link>
  );
}
