"use client";

// The lock (MESITA-7102; MESITA-7223, Pato 2026-12-17: Activity is open, only
// its money lists and bids wait). Until the place turns payments on for the
// first time, the pages in PAYMENTS_LOCKED_TABS show this one panel, linking
// Commerce, never an empty table. One-way: Stripe or the credits going off
// later hides nothing, since these pages are the place's record of what it
// owes and was paid. Display only: every money door still asks the server.

import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import { usePlaceTab } from "@/lib/place-tab";
import { commerceHref, PAYMENTS_LOCKED_TABS } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** `body` replaces the line for Commerce's own Payments page (MESITA-7230). */
export function SetUpPaymentsPanel({ placeId, body }: { placeId: string; body?: string }) {
  const t = useT();
  return (
    <div className="bg-card border-border flex flex-col items-center gap-4 rounded-2xl border px-6 py-16 text-center">
      <span className="bg-muted text-foreground flex size-12 items-center justify-center rounded-full">
        <LockSimpleIcon size={22} weight="bold" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-1.5">
        <p className="text-base font-semibold">{t("monitor.lockedTitle")}</p>
        <p className="text-muted-foreground text-sm">{body ?? t("monitor.lockedBody")}</p>
      </div>
      <Link
        href={commerceHref(placeId, "setup")}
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

export function PaymentsLock({ placeId, onboarded, children }: { placeId: string; onboarded: boolean; children: React.ReactNode }) {
  const tab = usePlaceTab();
  const locked = usePaymentsLocked(placeId, onboarded);
  if (locked && tab && PAYMENTS_LOCKED_TABS.includes(tab)) return <SetUpPaymentsPanel placeId={placeId} />;
  return <>{children}</>;
}
