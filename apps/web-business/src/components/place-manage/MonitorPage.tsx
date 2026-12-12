// One Monitor page (MESITA-4538): the place's list of one kind, read on the
// server with the URL's filters (?id= one row, ?customer= one guest), in one
// card. The server is the door: an editor gets the owner-only card. Live
// since MESITA-5806: an event on the place's channel re-reads it in place.
import { pagePeriod } from "@/lib/monitor-period-server";
import type { MonitorPeriod } from "@/lib/monitor-period";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { listMonitor } from "@/lib/business-api";
import { customerParam, monitorPageHref, uuidParam, type MonitorKind } from "@/lib/monitor";
import { getPlacePayments } from "@/lib/business-api";
import { MonitorCard, MonitorError, MonitorList } from "./MonitorList";
import { OpenStripeButton } from "./OpenStripeButton";
import { ExportButton, MonitorToolbar } from "./ExportButton";
import { Payouts } from "./Payouts";
import { MonitorAnalytics } from "./MonitorAnalytics";
import { CapabilityNote, CapabilityOff, monitorCapabilityOff } from "./CapabilityOff";
import { MONITOR_COLUMNS } from "@/lib/monitor-columns";
import { LiveRefresh } from "@/lib/realtime/live-page";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function MonitorPage({
  placeId,
  kind,
  page,
  searchParams,
}: {
  placeId: string;
  kind: MonitorKind;
  /** The URL segment, for Show all. */
  page: string;
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  // MESITA-6728: the period rides with the filter, so later pages and the export follow it.
  const period = await pagePeriod(sp);
  const filter = { id: uuidParam(sp.id), customer: customerParam(sp.customer), period };
  // Vouchers says when its capability is off (MESITA-4732).
  const capKind = kind === "vouchers" ? kind : null;
  const [r, payments] = await Promise.all([listMonitor(placeId, kind, filter), capKind ? getPlacePayments(placeId) : null]);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(placeId, page, filter)} />;
  const off = capKind && payments?.ok ? monitorCapabilityOff(capKind, payments.data) : null;
  const filtered = Boolean(filter.id || filter.customer);
  if (off && !filtered && r.data.rows.length === 0) {
    const columns = ["Guest", ...MONITOR_COLUMNS[kind].map((c) => c.label)];
    return (
      <div className="flex flex-col gap-4 sm:gap-6">
        <LiveRefresh />
        <CapabilityOff placeId={placeId} off={off} columns={columns} />
      </div>
    );
  }
  // Analytics on top (MESITA-4677): the server sends them on the first,
  // unfiltered page of Visits, Vouchers and Gifts only.
  const analytics =
    r.data.analytics && (kind === "visits" || kind === "vouchers" || kind === "gifts")
      ? ({ kind, ...r.data.analytics } as Parameters<typeof MonitorAnalytics>[0]["analytics"])
      : null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* MESITA-5806: a place event re-reads this page; the list keeps its place. */}
      <LiveRefresh />
      <MonitorToolbar>
        <ExportButton placeId={placeId} kind={kind} filter={filter} name={page === "money" ? "payments" : page} />
      </MonitorToolbar>
      {off ? <CapabilityNote placeId={placeId} off={off} /> : null}
      {/* MESITA-6728: the period over the numbers and the list. */}
      <PeriodPicker value={period} />
      {analytics ? <MonitorAnalytics analytics={analytics} currency={r.data.currency} /> : null}
      <MonitorCard>
        <MonitorList
          key={`${filter.id ?? ""}|${filter.customer ?? ""}|${period}`}
          placeId={placeId}
          kind={kind}
          initial={r.data}
          filter={filter}
          clearHref={`/places/${encodeURIComponent(placeId)}/${page}`}
        />
      </MonitorCard>
    </div>
  );
}

/** Payouts to the bank, its own page (MESITA-4679; the right column of
 *  Payments since MESITA-4564). The payments read is the door (an editor gets
 *  the owner-only card) and gives the place's timezone, which a payout's
 *  start reads in (MESITA-6026). */
export async function PayoutsPage({ placeId, period }: { placeId: string; period: MonitorPeriod }) {
  const [r, payments] = await Promise.all([listMonitor(placeId, "payments"), getPlacePayments(placeId)]);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(placeId, "payouts")} />;
  // Open Stripe only with a connected account (the dashboard needs one).
  const stripe = payments.ok && payments.data.account.state !== "none";
  // MESITA-4732: no Stripe account that can charge. With no account at all
  // there are no payouts, so the empty frame; otherwise past payouts show.
  const off = payments.ok ? monitorCapabilityOff("payouts", payments.data) : null;
  if (off && !stripe) {
    return (
      <div className="flex flex-col gap-4 sm:gap-6">
        <CapabilityOff placeId={placeId} off={off} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* MESITA-6549: Export on every Monitor page; Payouts adds Open Stripe. */}
      {stripe ? (
        <MonitorToolbar>
          <ExportButton placeId={placeId} kind="payouts" filter={{ period }} name="payouts" timezone={r.data.timezone} />
          <OpenStripeButton placeId={placeId} />
        </MonitorToolbar>
      ) : null}
      {off ? <CapabilityNote placeId={placeId} off={off} /> : null}
      <PeriodPicker value={period} />
      <Payouts key={period} placeId={placeId} timezone={r.data.timezone} period={period} />
    </div>
  );
}
