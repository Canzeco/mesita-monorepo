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
import { useCapabilities, usePlaceTab } from "@/lib/place-tab";
import { commerceHref, PAYMENTS_LOCKED_TABS } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** `body` replaces the line for Commerce's own Payments page (MESITA-7230). */
export function SetUpPaymentsPanel({ placeId, body }: { placeId: string; body?: string }) {
  const t = useT();
  return (
    <div className="bg-ds-paper mx-auto flex w-full flex-col items-center justify-center gap-ds-lg rounded-ds-xl px-ds-2xl py-ds-3xl text-center">
      {/* The system's EmptyState (MESITA-7626): a 56px tint-soft square. */}
      <span className="bg-ds-tint-soft text-ds-tint-soft-text flex size-14 items-center justify-center rounded-ds-lg">
        <LockSimpleIcon size={22} weight="bold" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-ds-xs">
        <p className="text-ds-title-3 font-semibold">{t("monitor.lockedTitle")}</p>
        <p className="text-ds-muted text-ds-subhead">{body ?? t("monitor.lockedBody")}</p>
      </div>
      <Link
        href={commerceHref(placeId, "setup")}
        className={cn(
          "bg-ds-ink text-ds-on-dark inline-flex h-ds-size-button items-center rounded-ds-full px-ds-2xl text-ds-headline font-semibold hover:opacity-90",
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
  // MESITA-7750: a place with Rewards has visits before it sells, so its
  // Visits page decides for itself what waits for Payments.
  const visitsOpen = useCapabilities().rewards && tab === "visits";
  if (locked && !visitsOpen && tab && PAYMENTS_LOCKED_TABS.includes(tab)) return <SetUpPaymentsPanel placeId={placeId} />;
  return <>{children}</>;
}
