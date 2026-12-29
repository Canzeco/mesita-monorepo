"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useT } from "@/i18n/useT";

/** The way back to For Investors, at the top of a thesis. */
export function BackToInvestors() {
  const t = useT();
  return (
    <Link
      href="/mesita#investors"
      className="text-ds-muted hover:text-ds-ink focus-visible:ring-ds-ink rounded-ds-sm -ml-1 inline-flex items-center gap-1.5 py-3 pr-2 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2"
    >
      <ChevronLeft aria-hidden className="size-[18px]" strokeWidth={2.4} />
      {t("guest.apps.investors.essay.back")}
    </Link>
  );
}

/** AN OLD LINK TO A SECTION THAT NOW HAS ITS OWN PAGE (MESITA-8114): the
 *  server never sees what follows the #, so the browser goes on. */
export function OldAnchor({ anchor, to }: { anchor: string; to: string }) {
  const router = useRouter();
  useEffect(() => {
    if (window.location.hash === anchor) router.replace(to);
  }, [anchor, to, router]);
  return null;
}
