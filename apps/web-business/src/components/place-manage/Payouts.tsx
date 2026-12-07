"use client";

// Payouts to your bank (MESITA-4538, Pato: "it must include payments and
// payouts to your bank"). Read live from Stripe after the payments list has
// rendered, so a slow Stripe never holds the page. Its own Older. Its own card,
// the right column beside card payments (MESITA-4564, Pato: "two columns.
// payments left, payouts right"). A click on a payout opens its modal (MESITA-5379).

import { useEffect, useState } from "react";
import Link from "next/link";
import { BankIcon } from "@phosphor-icons/react/dist/ssr";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { getPayouts } from "@/lib/business-api";
import {
  day,
  money,
  payoutStatus,
  when,
  type Payout,
  type PayoutsAnswer,
} from "@/lib/monitor";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { placeTabHref } from "@/lib/routes";
import { LoadFailed } from "@/components/shell/Page";
import { MonitorCard, MonitorEmpty, ROW } from "./MonitorList";
import { Line, OPENS, RowModal, useOpenRow } from "./RowModal";
import { cn } from "@/lib/utils";
import { PayoutsAnalyticsCard } from "./MonitorAnalytics";
import { StatusBox } from "./VoucherBadge";

const BANK = (size: number) => (
  <span className="bg-muted text-muted-foreground grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size }}>
    <BankIcon size={size / 2} aria-hidden />
  </span>
);

/** A payout's state in the brand's status colours (MESITA-5789). Payouts are
 *  not tickets, so the word stays `payoutStatus`'s; only its box is coloured:
 *  money at the bank green, on its way blue, waiting amber, failed red. */
const PAYOUT_TONE: Record<string, StatusColor> = {
  paid: "green",
  in_transit: "blue",
  pending: "amber",
  failed: "red",
  canceled: "grey",
};

function PayoutState({ status }: { status: string }) {
  return <StatusBox label={payoutStatus(status)} color={PAYOUT_TONE[status] ?? "grey"} />;
}

// Stripe's arrival_date is a calendar date at midnight UTC, never a place
// time: it reads in UTC. `created` is an instant: it reads in the place's.
function arrival(p: Payout, t: TFunction, lng: string): string | null {
  if (!p.arrival_date) return null;
  return t(p.status === "paid" ? "payouts.arrived" : "payouts.arrives", { date: day(p.arrival_date, "UTC", lng) });
}

/** One payout at every width: the bank over its state and arrival, the
 *  amount with its currency on the right; Stripe's reason for a failure on
 *  its own line, wrapping, so nothing widens the row at 375 px. */
function PayoutRow({ p, onOpen }: { p: Payout; onOpen: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const when = arrival(p, t, language);
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(ROW, OPENS, FOCUS_RING_CLASS, "min-h-14 w-full py-3 text-left")}>
        {BANK(32)}
        <span className="flex min-w-0 flex-col gap-1">
          <span className="truncate font-medium">{p.bank ?? t("payouts.yourBank")}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <PayoutState status={p.status} />
            {when ? <span className="text-muted-foreground text-xs whitespace-nowrap">{when}</span> : null}
          </span>
          {p.failure_message ? <span className="text-destructive text-xs break-words">{p.failure_message}</span> : null}
        </span>
        <span
          className={cn(
            "self-start pt-0.5 font-semibold whitespace-nowrap tabular-nums",
            p.status === "failed" && "text-muted-foreground line-through",
          )}
        >
          {money(p.amount_cents, p.currency)}
        </span>
      </button>
    </li>
  );
}

/** The list's bones while Stripe answers: three rows in the payout row's shape. */
function PayoutBones() {
  return (
    <ul className="divide-border divide-y" aria-busy="true" aria-label="Loading payouts">
      {[0, 1, 2].map((i) => (
        <li key={i} className={cn(ROW, "min-h-14 py-3")}>
          <span className="bg-muted size-8 animate-pulse rounded-full" />
          <span className="flex min-w-0 flex-col gap-2">
            <span className="bg-muted h-4 w-32 max-w-full animate-pulse rounded" />
            <span className="bg-muted h-3 w-24 max-w-full animate-pulse rounded" />
          </span>
          <span className="bg-muted h-4 w-16 animate-pulse rounded" />
        </li>
      ))}
    </ul>
  );
}

/** The read failed or Stripe did not answer: the shell's LoadFailed, inline in
 *  the flush card, with the server's words and Try again (MESITA-5946). */
function PayoutsFailed({ message, retryHref, onRetry }: { message: string; retryHref?: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div className="px-5 py-4 sm:px-6">
      <LoadFailed inline title={t("payouts.failed")} message={message} retryHref={retryHref} onRetry={onRetry} />
    </div>
  );
}

/** No Stripe account yet: what payouts are, and the way to Offers to connect one. */
function PayoutsNoAccount({ placeId }: { placeId: string }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      {BANK(44)}
      <p className="text-muted-foreground max-w-sm text-sm">{t("payouts.noAccount")}</p>
      <Link
        href={`/places/${encodeURIComponent(placeId)}/payments`}
        className={cn(
          "bg-action-business text-action-business-foreground inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold hover:opacity-90",
          FOCUS_RING_CLASS,
        )}
      >
        Payments
      </Link>
    </div>
  );
}

/** One payout's modal (MESITA-5379): the bank, the amount, when, and why it failed. */
function PayoutModal({ p, timezone, onClose }: { p: Payout; timezone: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <RowModal
      face={BANK(40)}
      title={p.bank ?? t("payouts.yourBank")}
      sub={arrival(p, t, language) ?? undefined}
      big={money(p.amount_cents, p.currency)}
      strike={p.status === "failed"}
      id={p.id}
      onClose={onClose}
    >
      <dl className="flex flex-col">
        <Line label="Status" value={payoutStatus(p.status)} />
        {p.created ? <Line label="Started" value={when(p.created, timezone, language)} /> : null}
        {p.arrival_date ? <Line label={p.status === "paid" ? "Arrived" : "Arrives"} value={day(p.arrival_date, "UTC", language)} /> : null}
        {p.failure_message ? <Line label="Why" value={p.failure_message} /> : null}
      </dl>
    </RowModal>
  );
}

/** `timezone`: the place's, for when a payout started (MESITA-6026). */
export function Payouts({ placeId, timezone }: { placeId: string; timezone: string }) {
  const t = useT();
  const [answer, setAnswer] = useState<PayoutsAnswer | null>(null);
  const [rows, setRows] = useState<Payout[]>([]);
  const modal = useOpenRow();
  const open = modal.openId ? rows.find((p) => p.id === modal.openId) : undefined;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void attempt(getPayouts(placeId)).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setAnswer(r.data);
      if (r.data.state === "ok") setRows(r.data.payouts);
    });
    return () => {
      live = false;
    };
  }, [placeId]);

  async function older() {
    if (answer?.state !== "ok" || !answer.next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(getPayouts(placeId, answer.next));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.state !== "ok") return setError(r.data.state);
    const { payouts } = r.data;
    // Later pages carry no analytics: keep the first answer's.
    setAnswer({ ...r.data, analytics: answer.analytics });
    setRows((all) => [...all, ...payouts]);
  }

  // MESITA-5368: the grid above the list, from the first answer only.
  const analytics = answer?.state === "ok" ? answer.analytics : undefined;
  return (
    <>
      {analytics ? <PayoutsAnalyticsCard a={analytics} /> : null}
      <MonitorCard>
        <section className="flex min-w-0 flex-col" aria-label="Payouts">
          {answer === null && !error ? <PayoutBones /> : null}
          {answer?.state === "stripe_error" || (answer === null && error) ? (
            <PayoutsFailed message={error ?? t("payouts.stripeError")} retryHref={placeTabHref(placeId, "payouts")} />
          ) : null}
          {answer?.state === "no_account" ? <PayoutsNoAccount placeId={placeId} /> : null}
          {answer?.state === "ok" ? (
            rows.length === 0 ? (
              <MonitorEmpty text={t("payouts.empty")} />
            ) : (
              <ul className="divide-border divide-y">
                {rows.map((p) => (
                  <PayoutRow key={p.id} p={p} onOpen={() => modal.open(p.id)} />
                ))}
              </ul>
            )
          ) : null}
          {/* Older payouts failed: the rows read so far stay, and Try again
              asks for the same page again in place of the Older button. */}
          {answer !== null && error ? (
            <PayoutsFailed
              message={error === "stripe_error" || error === "no_account" ? t("payouts.stripeError") : error}
              onRetry={() => void older()}
            />
          ) : null}
          {answer?.state === "ok" && answer.next && !error ? (
            <button
              type="button"
              className={cn(
                "text-muted-foreground hover:text-foreground hover:bg-muted/40 border-border min-h-11 border-t px-5 py-3 text-left text-sm font-semibold sm:px-6",
                FOCUS_RING_CLASS,
              )}
              disabled={busy}
              onClick={() => void older()}
            >
              {busy ? "Loading…" : "Older"}
            </button>
          ) : null}
        </section>
      </MonitorCard>
      {open ? <PayoutModal p={open} timezone={timezone} onClose={modal.close} /> : null}
    </>
  );
}
