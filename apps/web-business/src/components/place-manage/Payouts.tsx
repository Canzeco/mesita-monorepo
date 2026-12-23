"use client";

// Payouts to your bank (MESITA-4538, Pato: "it must include payments and
// payouts to your bank"). Read live from Stripe after the payments list has
// rendered, so a slow Stripe never holds the page. Its own Older. Its own card,
// the right column beside card payments (MESITA-4564, Pato: "two columns.
// payments left, payouts right"). A click on a payout opens its modal (MESITA-5379).
// Since MESITA-6549 the Monitor pattern's one table: Bank · Started · Arrives
// · Amount · Status, title and count on top, "Showing N of M" and Older at
// the bottom; the count is every payout Stripe lists (`listed`, any status), from the first answer.

import type { MonitorPeriod } from "@/lib/monitor-period";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BankIcon } from "@phosphor-icons/react/dist/ssr";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { getPayouts } from "@/lib/api/monitor";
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
import { knownTotal, MonitorCard, MonitorEmpty, TableFoot, TableHead } from "./MonitorFrame";
import { ROW } from "./MonitorList";
import { FromMesita } from "./FromMesita";
import { MonitorTable } from "./MonitorTable";
import type { Column } from "@/lib/monitor-columns";
import { AccountLines, Line, RowModal, useOpenRow } from "./RowModal";
import { withAccount } from "@/lib/row-account";
import { cn } from "@/lib/utils";
import { PayoutsAnalyticsCard } from "./MonitorAnalytics";
import { word } from "@/i18n/word";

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

// Stripe's arrival_date is a calendar date at midnight UTC, never a place
// time: it reads in UTC. `created` is an instant: it reads in the place's.
function arrival(p: Payout, t: TFunction, lng: string): string | null {
  if (!p.arrival_date) return null;
  return t(p.status === "paid" ? "payouts.arrived" : "payouts.arrives", { date: day(p.arrival_date, "UTC", lng) });
}

/** Payouts' columns, after the bank (MESITA-6549): Started (the place's
 *  time) · Arrives (Stripe's calendar date, read in UTC) · Amount · Status,
 *  the status box at the right. A failed amount is struck in its modal. */
const PAYOUT_COLUMNS: Column<Payout>[] = [
  // On a phone row both dates are the bank's grey line (phoneSub), not lines.
  { get label() { return word("payouts.label.started"); }, phone: "hide", text: (p, tz, lng) => (p.created ? when(p.created, tz, lng) : "—") },
  { get label() { return word("payouts.label.arrives"); }, phone: "hide", text: (p, _tz, lng) => (p.arrival_date ? day(p.arrival_date, "UTC", lng) : "—") },
  { get label() { return word("common.label.amount"); }, numeric: true, text: (p) => money(p.amount_cents, p.currency) },
  { get label() { return word("common.label.status"); }, text: (p) => payoutStatus(p.status), tone: (p) => PAYOUT_TONE[p.status] ?? "grey" },
];

/** The phone row's grey line (MESITA-6550): "Started 9 Dec · arrives 11 Dec",
 *  the start in the place's time, the arrival Stripe's UTC date. */
function payoutSub(p: Payout, tz: string, lng: string, t: TFunction): string | null {
  const parts = [
    p.created ? t("payouts.started", { date: day(p.created, tz, lng) }) : null,
    p.arrival_date ? t(p.status === "paid" ? "payouts.arrivedLower" : "payouts.arrivesLower", { date: day(p.arrival_date, "UTC", lng) }) : null,
  ];
  return parts.filter(Boolean).join(" · ") || null;
}

/** The table's bank cell: the bank mark and the bank's name; on a phone row
 *  the dates under it, wrapping (MESITA-6550). */
function BankCell({ p, sub }: { p: Payout; sub?: string | null }) {
  const t = useT();
  return (
    <span className="flex items-start gap-3 lg:items-center">
      {BANK(28)}
      <span className="flex min-w-0 flex-col">
        <span className="font-medium break-words lg:max-w-[12rem] lg:truncate">{p.bank ?? t("payouts.yourBank")}</span>
        {sub ? <span className="text-muted-foreground text-ds-caption-1 break-words">{sub}</span> : null}
      </span>
    </span>
  );
}

/** The list's bones while Stripe answers: three rows in the payout row's shape. */
function PayoutBones() {
  const t = useT();
  return (
    <ul className="divide-border divide-y" aria-busy="true" aria-label={t("payouts.label.loadingPayouts")}>
      {[0, 1, 2].map((i) => (
        <li key={i} className={cn(ROW, "min-h-14 py-3")}>
          <span className="bg-muted size-8 animate-pulse rounded-full" />
          <span className="flex min-w-0 flex-col gap-2">
            <span className="bg-muted h-4 w-32 max-w-full animate-pulse rounded-ds-xs" />
            <span className="bg-muted h-3 w-24 max-w-full animate-pulse rounded-ds-xs" />
          </span>
          <span className="bg-muted h-4 w-16 animate-pulse rounded-ds-xs" />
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
    <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
      {BANK(44)}
      <p className="text-muted-foreground max-w-sm text-ds-subhead">{t("payouts.noAccount")}</p>
      <Link
        href={`/places/${encodeURIComponent(placeId)}/payments`}
        className={cn(
          "bg-action-business text-action-business-foreground inline-flex h-11 items-center rounded-full px-5 text-ds-subhead font-semibold hover:opacity-90",
          FOCUS_RING_CLASS,
        )}
      >
        {t("common.label.commerce")}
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
        <Line label={t("common.label.status")} value={payoutStatus(p.status)} />
        {p.created ? <Line label={t("payouts.label.started")} value={when(p.created, timezone, language)} /> : null}
        {p.arrival_date ? <Line label={p.status === "paid" ? t("payouts.label.arrived") : t("payouts.label.arrives")} value={day(p.arrival_date, "UTC", language)} /> : null}
        {p.failure_message ? <Line label={t("payouts.label.why")} value={p.failure_message} /> : null}
      </dl>
      <AccountLines account={p.account} />
    </RowModal>
  );
}

/** `timezone`: the place's, for when a payout started (MESITA-6026). */
export function Payouts({ placeId, timezone, period = null }: { placeId: string; timezone: string; period?: MonitorPeriod | null }) {
  const t = useT();
  const [answer, setAnswer] = useState<PayoutsAnswer | null>(null);
  const [rows, setRows] = useState<Payout[]>([]);
  const modal = useOpenRow();
  const open = modal.openId ? rows.find((p) => p.id === modal.openId) : undefined;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void attempt(getPayouts(placeId, null, period)).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setAnswer(r.data);
      if (r.data.state === "ok") setRows(r.data.payouts);
    });
    return () => {
      live = false;
    };
  }, [placeId, period]);

  async function older() {
    if (answer?.state !== "ok" || !answer.next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(getPayouts(placeId, answer.next, period));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.state !== "ok") return setError(r.data.state);
    const { payouts } = r.data;
    // Later pages carry no analytics and no from_mesita: keep the first answer's.
    setAnswer({ ...r.data, analytics: answer.analytics, from_mesita: answer.from_mesita });
    setRows((all) => [...all, ...payouts]);
  }

  // MESITA-5368: the grid above the list, from the first answer only.
  const analytics = answer?.state === "ok" ? answer.analytics : undefined;
  return (
    <>
      {analytics ? <PayoutsAnalyticsCard a={analytics} /> : null}
      <MonitorCard>
        <section className="flex min-w-0 flex-col" aria-label={t("payouts.label.payouts")}>
          <TableHead
            title={t("payouts.label.payouts")}
            total={answer?.state === "ok" ? knownTotal(answer.analytics?.listed, rows.length, Boolean(answer.next)) : null}
          />
          {answer === null && !error ? <PayoutBones /> : null}
          {answer?.state === "stripe_error" || (answer === null && error) ? (
            <PayoutsFailed message={error ?? t("payouts.stripeError")} retryHref={placeTabHref(placeId, "payouts")} />
          ) : null}
          {answer?.state === "no_account" ? <PayoutsNoAccount placeId={placeId} /> : null}
          {answer?.state === "ok" ? (
            rows.length === 0 ? (
              <MonitorEmpty text={t("payouts.empty")} />
            ) : (
              <MonitorTable
                rows={rows}
                rowKey={(p) => p.id}
                guestLabel="Bank"
                guest={(p, sub) => <BankCell p={p} sub={sub} />}
                phoneSub={(p, tz, lng) => payoutSub(p, tz, lng, t)}
                columns={withAccount(PAYOUT_COLUMNS, answer.accounts)}
                timezone={timezone}
                onOpen={(p) => modal.open(p.id)}
              />
            )
          ) : null}
          {/* MESITA-7160: one of the place's Stripe accounts did not answer. */}
          {answer?.state === "ok" && answer.incomplete ? (
            <p role="status" className="text-muted-foreground border-hairline border-t px-4 py-3 text-ds-subhead sm:px-6">
              {t("payouts.incomplete")}
            </p>
          ) : null}
          {/* Older payouts failed: the rows read so far stay, and Try again
              asks for the same page again in place of the Older button. */}
          {answer !== null && error ? (
            <PayoutsFailed
              message={error === "stripe_error" || error === "no_account" ? t("payouts.stripeError") : error}
              onRetry={() => void older()}
            />
          ) : null}
          {answer?.state === "ok" && !error ? (
            <TableFoot
              shown={rows.length}
              total={knownTotal(answer.analytics?.listed, rows.length, Boolean(answer.next))}
              more={Boolean(answer.next)}
              busy={busy}
              onOlder={() => void older()}
            />
          ) : null}
        </section>
      </MonitorCard>
      <FromMesita rows={answer?.from_mesita} timezone={timezone} />
      {open ? <PayoutModal p={open} timezone={timezone} onClose={modal.close} /> : null}
    </>
  );
}
