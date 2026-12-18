"use client";

// The way from Payments to the money (MESITA-6807, Pato 2026-12-12: "some
// banner at the bottom to see activity and payouts"). Payments is settings
// only, so its last box is this one line and two links: Activity (its
// first page) and Payouts. No numbers here (MESITA-6731). While payments are
// locked, Payouts shows its own Set up payments panel.

import Link from "next/link";
import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { placeTabHref } from "@/lib/routes";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { ACTION, QUIET } from "./rows";

export function ActivityBanner({ placeId }: { placeId: string }) {
  const t = useT();
  const button = "h-11 flex-1 justify-center sm:flex-none";
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-6 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        <span aria-hidden className="bg-action-business text-action-business-foreground grid size-11 shrink-0 place-items-center rounded-xl">
          <ChartBarIcon size={24} weight="bold" />
        </span>
        <div className="min-w-0">
          <h2 className={CARD_TITLE_CLASS}>{t("offers.activityTitle")}</h2>
          <p className="text-muted-foreground mt-0.5 text-sm">{t("offers.activityLine")}</p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Link href={placeTabHref(placeId, "customers")} className={cn(ACTION, QUIET, button)}>
          {t("commerce.label.seeActivity")}
        </Link>
        <Link href={placeTabHref(placeId, "payouts")} className={cn(ACTION, button)}>
          {t("commerce.label.seePayouts")}
        </Link>
      </div>
    </Card>
  );
}
