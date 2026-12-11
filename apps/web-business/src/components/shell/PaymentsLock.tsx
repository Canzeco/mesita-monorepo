"use client";

// The money pages' lock (MESITA-6729, Pato 2026-12-11: "the console grows
// with the place"). Until payments are on (Stripe takes charges and the
// Credit Account is signed, `paymentsOn`), Visits, Vouchers, Bids, Gifts,
// Money and Payouts show none of the page: only this one panel, the same on
// every locked page, linking Payments. Opened by URL it is the same panel,
// never an empty table. Customers, Views, Profile, General and Premier open
// on day one. Display only: every money door still asks the server.

import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import { usePlaceTab } from "@/lib/place-tab";
import { PAYMENTS_LOCKED_TABS, placeTabHref } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export function SetUpPaymentsPanel({ placeId }: { placeId: string }) {
  const t = useT();
  return (
    <div className="bg-card border-border flex flex-col items-center gap-4 rounded-2xl border px-6 py-16 text-center">
      <span className="bg-muted text-foreground flex size-12 items-center justify-center rounded-full">
        <LockSimpleIcon size={22} weight="bold" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-1.5">
        <p className="text-base font-semibold">{t("monitor.lockedTitle")}</p>
        <p className="text-muted-foreground text-sm">{t("monitor.lockedBody")}</p>
      </div>
      <Link
        href={placeTabHref(placeId, "payments")}
        className={cn(
          "bg-action-business text-action-business-foreground inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold hover:opacity-90",
          FOCUS_RING_CLASS,
        )}
      >
        {t("monitor.lockedCta")}
      </Link>
    </div>
  );
}

export function PaymentsLock({ placeId, children }: { placeId: string; children: React.ReactNode }) {
  const tab = usePlaceTab();
  const locked = usePaymentsLocked(placeId);
  if (locked && tab && PAYMENTS_LOCKED_TABS.includes(tab)) return <SetUpPaymentsPanel placeId={placeId} />;
  return <>{children}</>;
}
