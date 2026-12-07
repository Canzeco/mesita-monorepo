"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Skeleton, Spinner } from "@/components/shared";
import { Panel } from "@/components/shared/Panel";
import {
  apiPartnerDashboardLink,
  commissionCounts,
  commissionTotals,
  type PartnerCommissionStatus,
  type PartnerPurchase,
  type PartnerTransfer,
} from "@/lib/api/partners";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useLocale, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { shortDate } from "./partners-language";
import type { PartnerRead } from "./use-partner-read";

// ME › PARTNERS › ACTIVITY (moved from the old console's Purchases and
// Payouts entries, MESITA-5788 → MESITA-6280). Every purchase that used the
// partner's code, newest first, with what was bought, for which place, the
// amount paid, the commission and where it stands; above it the commissions
// the partner keeps, one total per currency (a reversed one counts for
// nothing). With no purchases, one sentence. Beneath, the transfers Mesita
// sent to the partner's Stripe and one button into Stripe's own dashboard
// (a fresh single-use link per tap, MESITA-5894), shown once there is
// something to show. Hidden entirely while the guest is not a partner.

const STATUS_KEY: Record<PartnerCommissionStatus, string> = {
  pending: "mePartners.statusPending",
  transferred: "mePartners.statusTransferred",
  reversed: "mePartners.statusReversed",
  owed_back: "mePartners.statusOwedBack",
  void: "mePartners.statusVoid",
};

const STATUS_TONE: Record<PartnerCommissionStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  transferred: "bg-green-100 text-green-800",
  reversed: "bg-red-100 text-red-800",
  owed_back: "bg-red-100 text-red-800",
  void: "bg-muted text-muted-foreground",
};

type Purchases = { test_mode: boolean; purchases: PartnerPurchase[] };
type Payouts = { test_mode: boolean; transfers: PartnerTransfer[]; dashboard: boolean };

export function ActivityPanel({
  purchases,
  payouts,
  retry,
}: {
  purchases: PartnerRead<Purchases>;
  payouts: PartnerRead<Payouts>;
  retry: () => void;
}) {
  const t = useT();
  if (purchases.kind === "not_partner" || purchases.kind === "off") return null;
  const testMode =
    (purchases.kind === "ready" && purchases.data.test_mode) || (payouts.kind === "ready" && payouts.data.test_mode);
  return (
    <>
      {testMode ? (
        <p className="rounded-xl bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-800">
          {t("mePartners.testMode")}
        </p>
      ) : null}
      <Panel title={t("mePartners.activityTitle")} data-partners-activity>
        {purchases.kind === "ready" ? (
          <PurchasesBody purchases={purchases.data.purchases} />
        ) : purchases.kind === "failed" ? (
          <ReadFailed retry={retry} />
        ) : (
          <div className="flex flex-col gap-2 px-4 pt-2 pb-4">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-12 w-full" />
          </div>
        )}
      </Panel>
      {payouts.kind === "ready" && (payouts.data.dashboard || payouts.data.transfers.length > 0) ? (
        <TransfersPanel transfers={payouts.data.transfers} hasDashboard={payouts.data.dashboard} />
      ) : null}
    </>
  );
}

function ReadFailed({ retry }: { retry: () => void }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3 px-4 pt-2 pb-4">
      <span className="text-muted-foreground text-sm">{t("mePartners.loadFailed")}</span>
      <button
        type="button"
        onClick={retry}
        className="border-border text-foreground min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold"
      >
        {t("mePartners.retry")}
      </button>
    </div>
  );
}

function PurchasesBody({ purchases }: { purchases: PartnerPurchase[] }) {
  const t = useT();
  if (purchases.length === 0) {
    return <p className="text-muted-foreground px-4 pt-1 pb-4 text-sm">{t("mePartners.activityEmpty")}</p>;
  }
  const totals = commissionTotals(purchases);
  return (
    <>
      <div className="px-4 pt-2">
        <p className="text-muted-foreground text-xs font-semibold">{t("mePartners.earned")}</p>
        {totals.map((total) => (
          <p key={total.currency} className="text-foreground text-2xl font-bold tabular-nums">
            {moneyLabel(total.cents, total.currency)}
          </p>
        ))}
      </div>
      <ul className="divide-border border-border mt-3 flex flex-col divide-y border-t">
        {purchases.map((p) => (
          <PurchaseRow key={p.id} purchase={p} />
        ))}
      </ul>
    </>
  );
}

function PurchaseRow({ purchase: p }: { purchase: PartnerPurchase }) {
  const t = useT();
  const language = useLocale();
  const kept = commissionCounts(p.status);
  return (
    <li className="flex flex-col gap-1 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-foreground text-sm font-semibold">{boughtWords(t, p)}</p>
          <p className="text-muted-foreground truncate text-xs">
            {[p.place_name, shortDate(language, p.created_at)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <p
          className={cn(
            "shrink-0 text-right text-base font-semibold tabular-nums",
            kept ? "text-foreground" : "text-muted-foreground line-through",
          )}
        >
          {moneyLabel(p.commission_cents, p.currency)}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground shrink-0 text-xs">
          {t("mePartners.paid", { amount: moneyLabel(p.amount_paid_cents, p.currency) })}
        </p>
        <span className={cn("type-label min-w-0 rounded-xl px-2 py-0.5 text-right font-semibold", STATUS_TONE[p.status])}>
          {t(STATUS_KEY[p.status])}
        </span>
      </div>
    </li>
  );
}

type T = ReturnType<typeof useT>;

/** What was bought, in the reader's words: "Place added with Max", "Pro",
 *  "Upgrade to Max", "Renewal of Pro". */
function boughtWords(t: T, p: PartnerPurchase): string {
  const plan = p.plan === "max" ? "Max" : p.plan === "pro" ? "Pro" : null;
  switch (p.bought) {
    case "place_create":
      return plan ? t("mePartners.boughtPlaceWith", { plan }) : t("mePartners.boughtPlace");
    case "upgrade":
      return t("mePartners.boughtUpgrade");
    case "renewal":
      return plan ? t("mePartners.boughtRenewalOf", { plan }) : t("mePartners.boughtRenewal");
    case "max":
      return "Max";
    case "pro":
      return "Pro";
  }
}

function TransfersPanel({ transfers, hasDashboard }: { transfers: PartnerTransfer[]; hasDashboard: boolean }) {
  const t = useT();
  const language = useLocale();
  return (
    <Panel title={t("mePartners.transfersTitle")} data-partners-transfers>
      <p className="text-muted-foreground px-4 pt-1 text-sm">{t("mePartners.bankBody")}</p>
      {hasDashboard ? <DashboardButton /> : null}
      {transfers.length > 0 ? (
        <ul className="divide-border border-border mt-3 flex flex-col divide-y border-t">
          {transfers.map((tr) => {
            const kept = commissionCounts(tr.status);
            return (
              <li key={tr.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-foreground text-sm font-semibold">
                    {shortDate(language, tr.transferred_at ?? tr.created_at)}
                  </p>
                  {!kept ? (
                    <span
                      className={cn(
                        "type-label mt-1 inline-block rounded-full px-2 py-0.5 font-semibold",
                        STATUS_TONE[tr.status],
                      )}
                    >
                      {t(STATUS_KEY[tr.status])}
                    </span>
                  ) : null}
                </div>
                <p
                  className={cn(
                    "shrink-0 text-right text-base font-semibold tabular-nums",
                    kept ? "text-foreground" : "text-muted-foreground line-through",
                  )}
                >
                  {moneyLabel(tr.amount_cents, tr.currency)}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="pb-4" />
      )}
    </Panel>
  );
}

/** Into Stripe's own dashboard, where the bank payouts live: a fresh link
 *  per tap, opened in a new tab (a blocked tab leaves in this one). */
function DashboardButton() {
  const t = useT();
  const getSupabase = useLazyBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const open = async () => {
    setPending(true);
    setFailed(false);
    // Opened inside the tap, so the browser allows it; pointed at Stripe
    // once the fresh link is back.
    const tab = window.open("", "_blank");
    try {
      const url = await apiPartnerDashboardLink(getSupabase());
      if (!url) throw new Error("no dashboard link");
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.location.assign(url);
      }
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="px-4 pt-3">
      <button
        type="button"
        onClick={() => void open()}
        disabled={pending}
        className="border-border text-foreground flex min-h-11 w-full items-center justify-center gap-2 rounded-full border text-sm font-semibold disabled:opacity-60"
      >
        {pending ? <Spinner size="sm" /> : <ExternalLink className="h-4 w-4" aria-hidden />}
        {t("mePartners.openStripe")}
      </button>
      {failed ? (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {t("mePartners.openStripeFailed")}
        </p>
      ) : null}
    </div>
  );
}
