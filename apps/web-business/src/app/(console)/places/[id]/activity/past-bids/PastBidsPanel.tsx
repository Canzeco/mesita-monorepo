"use client";

// PERFORMANCE › BIDS (MESITA-6781; the lower half of Bids until then,
// MESITA-6544): four numbers, then every bid sent here, the live ones first,
// 50 ended at a time with Older. Accept lives on the Bids page alone. A row's
// ticket opens at ?open=<bidId>. Every figure is the server's.

import type { MonitorPeriod } from "@/lib/monitor-period";
import { useState } from "react";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { MonitorCard, MonitorEmpty, TableFoot, TableHead } from "@/components/place-manage/MonitorList";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import { MonitorToolbar, csv } from "@/components/place-manage/ExportButton";
import { useOpenRow } from "@/components/place-manage/RowModal";
import { QUIET_PILL_CLASS } from "@/components/shell/Page";
import { getBids, type BidCursor, type PlaceBid, type PlaceBids } from "@/lib/api/bids";
import { BID_TIMEZONE, bidBox, bidMoney, guestName, pctLabel } from "@/lib/bids";
import { isoLocal, when } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";
import { COMMERCE_ACCOUNT, STRIPE_ACCOUNT, withAccount } from "@/lib/row-account";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { BidTicket } from "../../bids/BidTicket";
import { BidGuest } from "../../bids/parts";
import { word } from "@/i18n/word";

const EXPORT_MAX = 5000;

const HISTORY_COLUMNS: Column<PlaceBid>[] = [
  { get label() { return word("bids.label.when"); }, phone: "sub", text: (b, tz, lng) => when(b.created_at, tz, lng), csv: (b, tz) => isoLocal(b.created_at, tz) },
  { get label() { return word("bids.label.guestPaid"); }, numeric: true, phone: "main", text: (b) => bidMoney(b.amount_cents, b.currency) },
  { get label() { return word("bids.label.bonus"); }, numeric: true, text: (b) => `${bidMoney(b.bonus_cents, b.currency)} · ${pctLabel(b.bonus_bps)}` },
  { get label() { return word("bids.label.youOwe"); }, numeric: true, ink: "red", text: (b) => bidMoney(b.credit_cents, b.currency) },
  { get label() { return word("common.label.status"); }, text: (b) => bidBox(b.status)?.label ?? "—", tone: (b) => bidBox(b.status)?.color ?? null },
];

/** The export's extra columns (both lists, one file). */
const exportHead = () => [
  word("bids.label.guest"),
  word("bids.label.when"),
  word("bids.label.guestPaid"),
  word("bids.label.bonus"),
  word("bids.label.bonusPct"),
  word("bids.label.youOwe"),
  word("bids.label.youReceive"),
  word("bids.label.placesCompeting"),
  word("bids.label.status"),
  word("bids.label.bidId"),
  COMMERCE_ACCOUNT.label,
  STRIPE_ACCOUNT.label,
];

function exportRow(b: PlaceBid): string[] {
  return [
    guestName(b.guest),
    isoLocal(b.created_at, BID_TIMEZONE),
    bidMoney(b.amount_cents, b.currency),
    bidMoney(b.bonus_cents, b.currency),
    pctLabel(b.bonus_bps),
    bidMoney(b.credit_cents, b.currency),
    bidMoney(b.place_cents, b.currency),
    String(b.places_count),
    bidBox(b.status)?.label ?? "",
    b.id,
    COMMERCE_ACCOUNT.text(b, BID_TIMEZONE),
    STRIPE_ACCOUNT.text(b, BID_TIMEZONE),
  ];
}

export function PastBidsPanel({ placeId, data, period }: { placeId: string; data: PlaceBids; period: MonitorPeriod | null }) {
  const t = useT();
  const [older, setOlder] = useState<{ rows: PlaceBid[]; next: BidCursor } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const { openId, open, close } = useOpenRow();

  const next = older ? older.next : data.next;
  // The live list comes oldest first; this page is newest first throughout.
  const first = [...[...data.live].reverse(), ...data.history];
  const rows = [...first, ...(older?.rows ?? []).filter((o) => !first.some((f) => f.id === o.id))];
  const { stats } = data;
  const cur = data.currency ?? rows[0]?.currency ?? "mxn";
  const openBid = openId ? (rows.find((b) => b.id === openId) ?? null) : null;

  async function loadOlder() {
    if (!next) return;
    setLoadingOlder(true);
    setOlderError(null);
    const r = await getBids(placeId, next, period).catch(() => null);
    setLoadingOlder(false);
    if (!r?.ok) return setOlderError(r ? r.error : t("bids.stale"));
    setOlder((o) => ({ rows: [...(o?.rows ?? []), ...r.data.history], next: r.data.next }));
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
        <button type="button" disabled={exporting} onClick={() => void exportCsv()} className={cn(QUIET_PILL_CLASS, "disabled:opacity-50 lg:h-12")}>
          <DownloadSimpleIcon size={14} weight="bold" aria-hidden />
          {exporting ? t("bids.label.exporting") : t("bids.label.export")}
        </button>
      </MonitorToolbar>

      <AnalyticsCard
        rows={[
          [t("bids.label.liveNow"), count(stats.live), t("bids.note.liveNow")],
          [t("bids.label.accepted"), count(stats.accepted), t("bids.note.accepted", { count: stats.sent })],
          [t("bids.label.youReceived"), bidMoney(stats.received_cents, cur), t("bids.note.youReceived"), "green"],
          [t("bids.label.youOwe"), bidMoney(stats.credit_cents, cur), t("bids.note.owe"), "red"],
        ]}
      />

      <MonitorCard>
        <TableHead title={t("bids.label.bids")} total={Math.max(rows.length, stats.ended + data.live.length)} />
        {rows.length === 0 ? (
          <MonitorEmpty text={t("bids.historyEmpty")} />
        ) : (
          <MonitorTable
            rows={rows}
            rowKey={(b) => b.id}
            guestLabel="Guest"
            guest={(b, sub) => <BidGuest bid={b} sub={sub} />}
            columns={withAccount(HISTORY_COLUMNS, data.accounts)}
            timezone={BID_TIMEZONE}
            onOpen={(b) => open(b.id)}
          />
        )}
        <TableFoot shown={rows.length} total={Math.max(rows.length, stats.ended + data.live.length)} more={Boolean(next)} busy={loadingOlder} error={olderError} onOlder={() => void loadOlder()} />
      </MonitorCard>
      {openBid ? <BidTicket bid={openBid} secondsLeft={null} onClose={close} /> : null}
    </div>
  );
}
