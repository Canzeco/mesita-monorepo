"use client";

// ACTIVITY › BIDS (MESITA-6781; the live bids joined it in MESITA-7738): the
// live bids with Not now and Accept (LiveBids), then four numbers, then every
// ended bid of the period, 50 at a time with Older, then How it works. A row's
// ticket opens at ?open=<bidId>. A row reads "MX$200 for MX$300 of food ·
// Small Bid", the bonus, what the place owes, what it answered (Not now, or
// the guest's card declined here) and the ticket's status (MESITA-7662).
// Every figure is the server's. The live bids stay out of the list: they are
// the card on top. The export has both. While Bid Credits is off (`bidsOn`
// false, MESITA-8235) the live card and How it works are not drawn: past bids only.

import type { MonitorPeriod } from "@/lib/monitor-period";
import { useMemo, useState } from "react";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { MonitorCard, MonitorEmpty, TableFoot, TableHead } from "@/components/place-manage/MonitorFrame";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import { MonitorToolbar, csv } from "@/components/place-manage/ExportButton";
import { useOpenRow } from "@/components/place-manage/RowModal";
import { HEADER_BUTTON_CLASS } from "@/components/shell/Page";
import { getBids, type BidCursor, type PlaceBid, type PlaceBids } from "@/lib/api/bids";
import { BID_TIMEZONE, answerKey, bidBox, bidMoney, guestName, pctLabel, sizeKey } from "@/lib/bids";
import { isoLocal, when } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";
import { useLiveRefresh } from "@/lib/realtime/live-page";
import { COMMERCE_ACCOUNT, STRIPE_ACCOUNT, withAccount } from "@/lib/row-account";
import { useT } from "@/i18n/useT";
import { HowBidsWork, LiveBids } from "./LiveBids";
import { BidGuest } from "./parts";
import { word } from "@/i18n/word";

const EXPORT_MAX = 5000;

type T = ReturnType<typeof useT>;

/** "MX$200 for MX$300 of food · Small Bid". */
const deal = (b: PlaceBid, t: T) => t("bids.deal", { paid: bidMoney(b.amount_cents, b.currency), credit: bidMoney(b.credit_cents, b.currency), size: t(sizeKey(b.size)) });
/** What this place answered, or nothing. */
const answered = (b: PlaceBid, t: T) => {
  const key = answerKey(b.your_answer);
  return key ? t(key) : "";
};

const historyColumns = (t: T): Column<PlaceBid>[] => [
  { label: t("bids.label.when"), phone: "sub", text: (b, tz, lng) => when(b.created_at, tz, lng), csv: (b, tz) => isoLocal(b.created_at, tz) },
  { label: t("bids.label.bid"), phone: "main", text: (b) => deal(b, t) },
  { label: t("bids.label.bonus"), numeric: true, text: (b) => `${bidMoney(b.bonus_cents, b.currency)} · +${pctLabel(b.bonus_bps)}` },
  { label: t("bids.label.youOwe"), numeric: true, ink: "red", text: (b) => bidMoney(b.credit_cents, b.currency) },
  { label: t("bids.label.yourAnswer"), text: (b) => answered(b, t) || "—" },
  { label: t("common.label.status"), text: (b) => bidBox(b.status)?.label ?? "—", tone: (b) => bidBox(b.status)?.color ?? null },
];

/** The export's columns (both lists, one file). */
const exportHead = () => [
  word("bids.label.guest"),
  word("bids.label.when"),
  word("bids.label.size"),
  word("bids.label.guestPaid"),
  word("bids.label.bonus"),
  word("bids.label.bonus") + " %",
  word("bids.label.youOwe"),
  word("bids.label.youReceive"),
  word("bids.label.placesSent"),
  word("bids.label.yourAnswer"),
  word("bids.label.status"),
  word("bids.label.bidId"),
  COMMERCE_ACCOUNT.label,
  STRIPE_ACCOUNT.label,
];

function exportRow(b: PlaceBid): string[] {
  const answer = answerKey(b.your_answer);
  return [
    guestName(b.guest),
    isoLocal(b.created_at, BID_TIMEZONE),
    b.size ? word(sizeKey(b.size)) : "",
    bidMoney(b.amount_cents, b.currency),
    bidMoney(b.bonus_cents, b.currency),
    pctLabel(b.bonus_bps),
    bidMoney(b.credit_cents, b.currency),
    bidMoney(b.place_cents, b.currency),
    String(b.places_count),
    answer ? word(answer) : "",
    bidBox(b.status)?.label ?? "",
    b.id,
    COMMERCE_ACCOUNT.text(b, BID_TIMEZONE),
    STRIPE_ACCOUNT.text(b, BID_TIMEZONE),
  ];
}

export function PastBidsPanel({ placeId, data: sent, period, canAccept, bidsOn }: { placeId: string; data: PlaceBids; period: MonitorPeriod | null; canAccept: boolean; bidsOn: boolean }) {
  const t = useT();
  // What the page shows: the server's answer, or a later re-read of it. The
  // re-read is the panel's own, never router.refresh nor a remount: a failed
  // one keeps the page, so an open Accept never goes away under it.
  const [shown, setShown] = useState({ sent, period, data: sent });
  if (shown.sent !== sent) setShown({ sent, period, data: sent });
  const { data } = shown;
  // The rows past the first page, of the period they were read for.
  const [olderState, setOlder] = useState<{ period: MonitorPeriod | null; rows: PlaceBid[]; next: BidCursor } | null>(null);
  const older = olderState?.period === period ? olderState : null;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const { openId, open, close } = useOpenRow();
  const columns = useMemo(() => historyColumns(t), [t]);

  const next = older ? older.next : data.next;
  // Newest first; a bid read twice shows its latest read.
  const rows = [...data.history, ...(older?.rows ?? [])].filter((b, i, all) => all.findIndex((o) => o.id === b.id) === i);
  const { stats } = data;
  const cur = data.currency ?? data.live[0]?.currency ?? rows[0]?.currency ?? "mxn";

  async function reread() {
    const r = await getBids(placeId, null, period).catch(() => null);
    if (!r?.ok) return;
    // A bid the new first page pushes off stays in the list.
    setOlder((o) => (o?.period === period ? { ...o, rows: [...data.history, ...o.rows] } : o));
    setShown((s) => (s.period === period ? { ...s, data: r.data } : s));
  }
  useLiveRefresh(() => void reread());

  async function loadOlder() {
    if (!next) return;
    setLoadingOlder(true);
    setOlderError(null);
    const r = await getBids(placeId, next, period).catch(() => null);
    setLoadingOlder(false);
    if (!r?.ok) return setOlderError(r ? r.error : t("bids.stale"));
    setOlder((o) => ({ period, rows: [...(o?.period === period ? o.rows : data.history), ...r.data.history], next: r.data.next }));
  }

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      const first = await getBids(placeId, null, period);
      if (!first.ok) throw new Error(first.error);
      const rows: string[][] = [exportHead(), ...[...first.data.live].reverse().map(exportRow), ...first.data.history.map(exportRow)];
      let cursor = first.data.next;
      while (cursor && rows.length <= EXPORT_MAX) {
        const r = await getBids(placeId, cursor, period);
        if (!r.ok) throw new Error(r.error);
        rows.push(...r.data.history.map(exportRow));
        cursor = r.data.next;
      }
      const url = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `mesita-bids-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : t("bids.label.exportFailed"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        {exportError ? (
          <span role="alert" className="text-destructive text-ds-caption-1">
            {exportError}
          </span>
        ) : null}
        <button type="button" disabled={exporting} onClick={() => void exportCsv()} className={HEADER_BUTTON_CLASS}>
          <DownloadSimpleIcon size={18} aria-hidden />
          {exporting ? t("bids.label.exporting") : t("bids.label.export")}
        </button>
      </MonitorToolbar>

      <LiveBids placeId={placeId} initial={data} canAccept={canAccept} on={bidsOn} rows={rows} openId={openId} open={open} close={close} onEnded={() => void reread()} />

      <AnalyticsCard
        rows={[
          [t("bids.label.sentToYou"), count(stats.sent), t("bids.note.sentToYou")],
          [t("bids.label.accepted"), count(stats.accepted), t("bids.note.accepted", { count: stats.sent })],
          [t("bids.label.youReceived"), bidMoney(stats.received_cents, cur), t("bids.note.youReceived"), "green"],
          [t("bids.label.youOwe"), bidMoney(stats.credit_cents, cur), t("bids.note.owe"), "red"],
        ]}
      />

      <MonitorCard>
        <TableHead title={t("bids.label.pastBids")} total={Math.max(rows.length, stats.ended)} />
        {rows.length === 0 ? (
          <MonitorEmpty text={t("bids.historyEmpty")} />
        ) : (
          <MonitorTable
            rows={rows}
            rowKey={(b) => b.id}
            guestLabel="Guest"
            guest={(b, sub) => <BidGuest bid={b} sub={sub} />}
            columns={withAccount(columns, data.accounts)}
            timezone={BID_TIMEZONE}
            onOpen={(b) => open(b.id)}
          />
        )}
        <TableFoot shown={rows.length} total={Math.max(rows.length, stats.ended)} more={Boolean(next)} busy={loadingOlder} error={olderError} onOlder={() => void loadOlder()} />
      </MonitorCard>

      {bidsOn ? <HowBidsWork /> : null}
    </div>
  );
}
