"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Spinner } from "@/components/shared";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import {
  apiPartnerDashboardLink,
  apiPartnerPayoutsList,
  commissionCounts,
  type PartnerTransfer,
} from "@/lib/api/partners";
import { useLocale, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { shortDate } from "./partners-language";
import { CARD, ConsoleReadState, NeedsStripe, PartnersFrame, TestModeNote, useConsoleRead } from "./PartnersFrame";
import { STATUS_KEY, STATUS_TONE } from "./PartnersPurchases";

// THE PAYOUTS ENTRY (MESITA-5788, Genesis I4 point 4): the transfers Mesita
// sent to the partner's Stripe account, newest first, each with its date
// and amount (consumer-partner-payouts-list), and one button into Stripe's
// own dashboard, where the bank payouts live: Stripe decides when money
// reaches the bank, so the console does not copy its schedule. Stripe's
// login link is single use, so the read only says whether the dashboard can
// be opened and each tap asks the server for a fresh link (MESITA-5894: no
// link is made on a read) and opens it in a new tab (the console stays); a
// blocked tab falls back to leaving for Stripe in this one. A transfer taken
// back reads as reversed.

export function PartnersPayouts() {
  const supabase = useBrowserSupabase();
  const read = useCallback(() => apiPartnerPayoutsList(supabase), [supabase]);
  const { state, retry } = useConsoleRead(read);

  return (
    <PartnersFrame entry="payouts">
      {state.kind === "ready" ? (
        <>
          <TestModeNote on={state.data.test_mode} />
          <DashboardCard hasDashboard={state.data.dashboard} />
          <TransfersCard transfers={state.data.transfers} />
        </>
      ) : state.kind === "not_partner" ? (
        <>
          <NeedsStripe />
          <TransfersCard transfers={[]} />
        </>
      ) : (
        <ConsoleReadState state={state} retry={retry} />
      )}
    </PartnersFrame>
  );
}

function DashboardCard({ hasDashboard }: { hasDashboard: boolean }) {
  const t = useT();
  const supabase = useBrowserSupabase();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const open = async () => {
    setPending(true);
    setFailed(false);
    // Opened inside the tap, so the browser allows it; pointed at Stripe
    // once the fresh link is back.
    const tab = window.open("", "_blank");
    try {
      const dashboard_url = await apiPartnerDashboardLink(supabase);
      if (!dashboard_url) throw new Error("no dashboard link");
      if (tab) {
        tab.opener = null;
        tab.location.href = dashboard_url;
      } else {
        window.location.assign(dashboard_url);
      }
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <section className={CARD} aria-labelledby="partners-bank">
      <h2 id="partners-bank" className="text-foreground text-lg font-semibold">
        {t("partners.bankTitle")}
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">{t("partners.bankBody")}</p>
      {hasDashboard ? (
        <button
          type="button"
          onClick={() => void open()}
          disabled={pending}
          className="border-border text-foreground mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border text-base font-semibold disabled:opacity-60"
        >
          {pending ? <Spinner size="sm" /> : <ExternalLink className="h-4 w-4" aria-hidden />}
          {t("partners.openStripe")}
        </button>
      ) : (
        <>
          <p className="text-foreground mt-4 text-sm">{t("partners.bankNeedsStripe")}</p>
          <Link
            href="/"
            className="border-border text-foreground mt-4 inline-flex h-12 w-full items-center justify-center rounded-full border text-base font-semibold"
          >
            {t("partners.navStripe")}
          </Link>
        </>
      )}
      {failed && (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {t("partners.openStripeFailed")}
        </p>
      )}
    </section>
  );
}

function TransfersCard({ transfers }: { transfers: PartnerTransfer[] }) {
  const t = useT();
  const language = useLocale();
  return (
    <section className={CARD} aria-labelledby="partners-transfers">
      <h2 id="partners-transfers" className="text-foreground text-lg font-semibold">
        {t("partners.transfersTitle")}
      </h2>
      {transfers.length === 0 ? (
        <p className="text-muted-foreground mt-1 text-sm">{t("partners.transfersEmpty")}</p>
      ) : (
        <ul className="divide-border mt-3 flex flex-col divide-y">
          {transfers.map((tr) => {
            const kept = commissionCounts(tr.status);
            return (
              <li key={tr.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-foreground text-sm font-semibold">
                    {shortDate(language, tr.transferred_at ?? tr.created_at)}
                  </p>
                  {!kept && (
                    <span
                      className={cn(
                        "mt-1 inline-block rounded-full px-2 py-0.5 type-label font-semibold",
                        STATUS_TONE[tr.status],
                      )}
                    >
                      {t(STATUS_KEY[tr.status])}
                    </span>
                  )}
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
      )}
    </section>
  );
}
