"use client";

import { useCallback } from "react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import {
  apiPartnerPurchasesList,
  commissionCounts,
  commissionTotals,
  type PartnerCommissionStatus,
  type PartnerPurchase,
} from "@/lib/api/partners";
import { useLocale, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { shortDate } from "./partners-language";
import { CARD, ConsoleReadState, NeedsStripe, PartnersFrame, TestModeNote, useConsoleRead } from "./PartnersFrame";

// THE PURCHASES ENTRY (MESITA-5788, Genesis I4 point 3): every purchase that
// used the partner's code, newest first (consumer-partner-purchases-list),
// each with its date, what was bought and for which place, the amount paid,
// the commission and where it stands in plain words. Above the list, the
// commissions the partner keeps, one total per currency: a reversed one
// counts for nothing and reads as reversed, never as paid. Every amount is
// the shared money format with its currency (moneyLabel: never a bare "$").

export const STATUS_KEY: Record<PartnerCommissionStatus, string> = {
  pending: "partners.statusPending",
  transferred: "partners.statusTransferred",
  reversed: "partners.statusReversed",
  owed_back: "partners.statusOwedBack",
  void: "partners.statusVoid",
};

export const STATUS_TONE: Record<PartnerCommissionStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  transferred: "bg-green-100 text-green-800",
  reversed: "bg-red-100 text-red-800",
  owed_back: "bg-red-100 text-red-800",
  void: "bg-muted text-muted-foreground",
};

export function PartnersPurchases() {
  const supabase = useBrowserSupabase();
  const read = useCallback(() => apiPartnerPurchasesList(supabase), [supabase]);
  const { state, retry } = useConsoleRead(read);

  return (
    <PartnersFrame entry="purchases">
      {state.kind === "ready" ? (
        <>
          <TestModeNote on={state.data.test_mode} />
          <PurchasesCard purchases={state.data.purchases} />
        </>
      ) : state.kind === "not_partner" ? (
        <>
          <NeedsStripe />
          <PurchasesCard purchases={[]} />
        </>
      ) : (
        <ConsoleReadState state={state} retry={retry} />
      )}
    </PartnersFrame>
  );
}

function PurchasesCard({ purchases }: { purchases: PartnerPurchase[] }) {
  const t = useT();
  const totals = commissionTotals(purchases);
  return (
    <section className={CARD} aria-labelledby="partners-purchases">
      <h2 id="partners-purchases" className="text-foreground text-lg font-semibold">
        {t("partners.purchasesTitle")}
      </h2>
      {purchases.length === 0 ? (
        <p className="text-muted-foreground mt-1 text-sm">{t("partners.purchasesEmpty")}</p>
      ) : (
        <>
          <div className="mt-3">
            <p className="text-muted-foreground text-xs font-semibold uppercase">{t("partners.earned")}</p>
            {totals.map((total) => (
              <p key={total.currency} className="text-foreground text-3xl font-semibold tabular-nums">
                {moneyLabel(total.cents, total.currency)}
              </p>
            ))}
          </div>
          <ul className="divide-border mt-4 flex flex-col divide-y">
            {purchases.map((p) => (
              <PurchaseRow key={p.id} purchase={p} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function PurchaseRow({ purchase: p }: { purchase: PartnerPurchase }) {
  const t = useT();
  const language = useLocale();
  const kept = commissionCounts(p.status);
  return (
    <li className="flex flex-col gap-1 py-3">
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
          {t("partners.paid", { amount: moneyLabel(p.amount_paid_cents, p.currency) })}
        </p>
        <span className={cn("min-w-0 rounded-xl px-2 py-0.5 text-right type-label font-semibold", STATUS_TONE[p.status])}>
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
      return plan ? t("partners.boughtPlaceWith", { plan }) : t("partners.boughtPlace");
    case "upgrade":
      return t("partners.boughtUpgrade");
    case "renewal":
      return plan ? t("partners.boughtRenewalOf", { plan }) : t("partners.boughtRenewal");
    case "max":
      return "Max";
    case "pro":
      return "Pro";
  }
}
