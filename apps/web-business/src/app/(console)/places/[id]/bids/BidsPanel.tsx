"use client";

// MONITOR › BIDS (MESITA-6544, Pato's mockup 2026-12-09; the Monitor pattern
// of MESITA-6549/6550/6551): one header (Settings in Payments · Export), one
// row of four numbers, then two tables: Live now and History.
//
//   Live now   Guest · Guest pays · Bonus now (black, "falling") · You owe
//              in food (red) · You receive now (green, the whole price, with
//              "Mesita's fee MX$100, billed monthly" under it; MESITA-6768) ·
//              Places competing (a bold amber box) · Time left · Accept
//              (green). Header right: the credit room, "MX$12,000 of
//              MX$18,000 credits available". Below lg a live bid is one
//              block: guest and time left; You receive now and You owe in
//              food side by side; the amber box beside a full-height Accept.
//   History    Guest · When · Guest paid · Bonus · Credit you owe · Status,
//              50 at a time with Older; below lg MonitorTable's phone rows.
//
// Colours (Pato, final): green only for money the place receives; Credit you
// owe red wherever it shows; Bonus now black. Every figure is the server's.
// The live list reads again every 5 s (scope "live", lib/use-live-bids) while
// the tab is visible, never during an Accept; the whole page reads again when
// a bid leaves the live list or after an Accept. The countdowns tick each
// second from the last read. Accept is hidden for editors (business-bid-accept
// is owner or staff) and off with "Not enough credit available" when the
// credit does not fit the room. A row's ticket opens at ?open=<bidId>, the
// one bid deep link (MESITA-6545's push opens the same).

import type { MonitorPeriod } from "@/lib/monitor-period";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { GearSixIcon, DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { MonitorCard, MonitorEmpty } from "@/components/place-manage/MonitorList";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import { MonitorToolbar, csv } from "@/components/place-manage/ExportButton";
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import { useOpenRow } from "@/components/place-manage/RowModal";
import { acceptBid, getBids, type BidCursor, type PlaceBid, type PlaceBids } from "@/lib/business-api";
import {
  BID_TIMEZONE,
  BIDS_PAGE_POLL_MS,
  bidBox,
  bidMoney,
  clockLabel,
  guestName,
  pctLabel,
  secondsLeftNow,
} from "@/lib/bids";
import { isoLocal, when } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";
import { placeTabHref } from "@/lib/routes";
import { useLiveBids } from "@/lib/use-live-bids";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { ACCEPT_BUTTON, AcceptDialog, type AcceptState } from "./AcceptDialog";
import { BidTicket } from "./BidTicket";

const OUTLINED =
  "bg-card border-border text-foreground hover:bg-muted inline-flex h-11 items-center gap-1.5 rounded-full border px-4 lg:h-9 lg:px-3.5 text-sm font-semibold disabled:opacity-50";
/** "10 places": the bold amber box that must stand out (Pato). */
const AMBER_BOX = "bg-status-amber text-status-amber-foreground inline-flex items-center justify-center rounded-lg px-2.5 py-1.5 text-sm font-bold whitespace-nowrap";
const GREEN = "text-status-green-foreground font-semibold";
const RED = "text-status-red-foreground font-semibold";
const CELL = "px-3 py-3 text-sm whitespace-nowrap first:pl-5 last:pr-5";
const EXPORT_MAX = 5000;

/** A second-by-second clock for the countdowns. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function Guest({ bid, sub }: { bid: PlaceBid; sub?: string | null }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <GuestAvatar face={bid.guest.private ? null : { avatar_url: bid.guest.avatar_url, instagram: false }} size={28} />
      <span className="flex min-w-0 flex-col">
        <span className={cn("truncate font-semibold", bid.guest.private && "text-muted-foreground font-normal")}>{guestName(bid.guest)}</span>
        {sub ? <span className="text-muted-foreground truncate text-xs">{sub}</span> : null}
      </span>
    </span>
  );
}

/** The History table's columns; the CSV export reads the same. */
const HISTORY_COLUMNS: Column<PlaceBid>[] = [
  { label: "When", phone: "sub", text: (b, tz, lng) => when(b.created_at, tz, lng), csv: (b, tz) => isoLocal(b.created_at, tz) },
  { label: "Guest paid", numeric: true, phone: "main", text: (b) => bidMoney(b.amount_cents, b.currency) },
  { label: "Bonus", numeric: true, text: (b) => `${bidMoney(b.bonus_cents, b.currency)} · ${pctLabel(b.bonus_bps)}` },
  { label: "Credit you owe", numeric: true, ink: "red", text: (b) => bidMoney(b.credit_cents, b.currency) },
  { label: "Status", text: (b) => bidBox(b.status)?.label ?? "—", tone: (b) => bidBox(b.status)?.color ?? null },
];

/** The export's extra columns (both lists, one file). */
const EXPORT_HEAD = ["Guest", "When", "Guest paid", "Bonus", "Bonus %", "Credit you owe", "You receive", "Mesita's fee (billed monthly)", "Places competing", "Status", "Bid ID"];

function exportRow(b: PlaceBid): string[] {
  return [
    guestName(b.guest),
    isoLocal(b.created_at, BID_TIMEZONE),
    bidMoney(b.amount_cents, b.currency),
    bidMoney(b.bonus_cents, b.currency),
    pctLabel(b.bonus_bps),
    bidMoney(b.credit_cents, b.currency),
    bidMoney(b.amount_cents, b.currency),
    bidMoney(b.fee_cents, b.currency),
    String(b.places_count),
    bidBox(b.status)?.label ?? "",
    b.id,
  ];
}

export function BidsPanel({
  placeId,
  initial,
  canAccept,
  period = null,
}: {
  placeId: string;
  initial: PlaceBids;
  canAccept: boolean;
  /** MESITA-6754: History and the four numbers follow the page's period. */
  period?: MonitorPeriod | null;
}) {
  const t = useT();
  const now = useNow();
  const [full, setFull] = useState(initial);
  const [older, setOlder] = useState<{ rows: PlaceBid[]; next: BidCursor }>({ rows: [], next: initial.next });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [accepting, setAccepting] = useState<{ id: string; state: AcceptState } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [firstRead] = useState(() => ({ data: { place_credit: initial.place_credit, live: initial.live }, readAt: Date.now() }));
  const polled = useLiveBids({
    placeId,
    enabled: true,
    intervalMs: BIDS_PAGE_POLL_MS,
    paused: accepting?.state.kind === "submitting",
    initial: firstRead,
  });
  const live = polled.data?.live ?? full.live;
  const credit = polled.data?.place_credit ?? full.place_credit;
  const readAt = polled.readAt || firstRead.readAt;
  const { openId, open, close } = useOpenRow();

  /** The whole page again: the four numbers and the first page of History. */
  const reload = useCallback(async () => {
    // A failed read (network, transport) keeps the page as it is; it never
    // throws, so whatever waits on it still runs.
    const r = await getBids(placeId, null, period).catch(() => null);
    if (!r?.ok) return;
    setFull(r.data);
    setOlder((o) => ({ rows: o.rows.filter((x) => !r.data.history.some((h) => h.id === x.id)), next: o.rows.length ? o.next : r.data.next }));
  }, [placeId, period]);

  // A bid that leaves the live list (accepted, taken, expired, cancelled)
  // moves to History: read the page again. While a window is open on it,
  // the window closes; the ticket opens when this place won it.
  const liveIds = useMemo(() => live.map((b) => b.id).join(","), [live]);
  const lastIds = useRef(liveIds);
  const acceptingRef = useRef(accepting);
  useEffect(() => {
    acceptingRef.current = accepting;
  }, [accepting]);
  useEffect(() => {
    if (lastIds.current === liveIds) return;
    const gone = lastIds.current.split(",").filter((id) => id && !liveIds.split(",").includes(id));
    lastIds.current = liveIds;
    if (gone.length === 0) return;
    void reload().finally(() => {
      const a = acceptingRef.current;
      if (a && gone.includes(a.id)) {
        setAccepting(null);
        if (a.state.kind === "processing" || a.state.kind === "unknown") open(a.id);
      }
    });
  }, [liveIds, reload, open]);

  async function onAccept(bid: PlaceBid) {
    setAccepting({ id: bid.id, state: { kind: "submitting" } });
    let answer: Awaited<ReturnType<typeof acceptBid>>;
    try {
      answer = await acceptBid(placeId, bid.id);
    } catch {
      answer = { outcome: "unknown" };
    }
    if (answer.outcome === "accepted") {
      setAccepting(null);
      await Promise.all([reload(), polled.refresh()]);
      open(bid.id);
      return;
    }
    if (answer.outcome === "processing") {
      setAccepting({ id: bid.id, state: { kind: "processing", message: answer.message || t("bids.processing") } });
    } else if (answer.outcome === "unknown") {
      setAccepting({ id: bid.id, state: { kind: "unknown" } });
    } else if (answer.status === 404) {
      setAccepting(null);
    } else {
      setAccepting({ id: bid.id, state: { kind: "refused", message: answer.message } });
    }
    void polled.refresh();
    void reload();
  }

  async function loadOlder() {
    if (!older.next) return;
    setLoadingOlder(true);
    const r = await getBids(placeId, older.next, period);
    setLoadingOlder(false);
    if (!r.ok) return;
    setOlder((o) => ({ rows: [...o.rows, ...r.data.history.filter((h) => !o.rows.some((x) => x.id === h.id))], next: r.data.next }));
  }

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      const first = await getBids(placeId, null, period);
      if (!first.ok) throw new Error(first.error);
      const rows: string[][] = [EXPORT_HEAD, ...first.data.live.map(exportRow), ...first.data.history.map(exportRow)];
      let next = first.data.next;
      while (next && rows.length <= EXPORT_MAX) {
        const r = await getBids(placeId, next, period);
        if (!r.ok) throw new Error(r.error);
        rows.push(...r.data.history.map(exportRow));
        next = r.data.next;
      }
      const url = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `mesita-bids-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }

  const history = [...full.history, ...older.rows];
  const historyTotal = Math.max(history.length, full.stats.ended);
  const all = [...live, ...history];
  const openBid = openId ? (all.find((b) => b.id === openId) ?? null) : null;
  const acceptBidRow = accepting ? (live.find((b) => b.id === accepting.id) ?? null) : null;
  const left = (b: PlaceBid) => secondsLeftNow(b, readAt, now);
  const { stats } = full;
  const cur = live[0]?.currency ?? history[0]?.currency ?? "mxn";

  const acceptButton = (b: PlaceBid, tall = false) => {
    if (!canAccept) return null;
    const s = left(b);
    const off = b.fits === false || s <= 0 || accepting !== null;
    return (
      <button
        type="button"
        disabled={off}
        onClick={() => setAccepting({ id: b.id, state: { kind: "idle" } })}
        className={cn(ACCEPT_BUTTON, FOCUS_RING_CLASS, tall && "h-auto self-stretch")}
        aria-label={`Accept ${guestName(b.guest)}'s bid`}
      >
        Accept
      </button>
    );
  };
  const clock = (b: PlaceBid) => {
    const s = left(b);
    return s > 0 ? (
      <span className="tabular-nums" role="timer" aria-label={t("bids.clockLabel", { time: clockLabel(s) })}>
        {clockLabel(s)}
      </span>
    ) : (
      <span className="text-muted-foreground">{t("bids.timeUp")}</span>
    );
  };

  return (
    <div className="flex flex-col gap-4 pb-8">
      <MonitorToolbar>
        {exportError ? (
          <span role="alert" className="text-destructive text-xs">
            {exportError}
          </span>
        ) : null}
        <Link href={`${placeTabHref(placeId, "payments")}#bids`} className={cn(OUTLINED, FOCUS_RING_CLASS, TOUCH_TARGET_CLASS)}>
          <GearSixIcon size={14} weight="bold" aria-hidden />
          Settings in Payments
        </Link>
        <button type="button" disabled={exporting} onClick={() => void exportCsv()} className={cn(OUTLINED, FOCUS_RING_CLASS, TOUCH_TARGET_CLASS)}>
          <DownloadSimpleIcon size={14} weight="bold" aria-hidden />
          {exporting ? "Exporting…" : "Export"}
        </button>
      </MonitorToolbar>

      <AnalyticsCard
        rows={[
          ["Live now", count(stats.live)],
          ["Accepted", count(stats.accepted), t("bids.acceptedOf", { count: stats.sent })],
          ["You received", bidMoney(stats.received_cents, cur), t("bids.oweMesita", { amount: bidMoney(stats.fee_cents, cur) }), "green"],
          ["Credit you gave", bidMoney(stats.credit_cents, cur), t("bids.ofItBonus", { amount: bidMoney(stats.bonus_cents, cur) })],
        ]}
      />

      {polled.stale || polled.off ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t("bids.stale")}
        </p>
      ) : null}

      {/* LIVE NOW */}
      <MonitorCard>
        <div className="border-border flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3 sm:px-5">
          <h2 className="text-base font-semibold">Live now</h2>
          {credit ? (
            <p className="text-muted-foreground text-sm tabular-nums">
              {t("bids.creditAvailable", { available: bidMoney(credit.available_cents, cur), limit: bidMoney(credit.limit_cents, cur) })}
            </p>
          ) : null}
        </div>
        {live.length === 0 ? (
          <MonitorEmpty text={t("bids.liveEmpty")} />
        ) : (
          <>
            {/* Below lg: one block per live bid. */}
            <ul className="divide-border divide-y lg:hidden">
              {live.map((b) => (
                <li key={b.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5">
                  <div className="flex items-center justify-between gap-3">
                    <Guest bid={b} sub={`${bidMoney(b.amount_cents, b.currency)} · ${t("bids.falling")} ${pctLabel(b.bonus_bps)}`} />
                    <span className="shrink-0 text-sm font-semibold">{clock(b)}</span>
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-muted-foreground text-xs">{t("bids.receiveNow")}</dt>
                      <dd className={cn(GREEN, "text-lg tabular-nums")}>{bidMoney(b.amount_cents, b.currency)}</dd>
                      <dd className="text-muted-foreground text-xs">{t("bids.feeMonthly", { amount: bidMoney(b.fee_cents, b.currency) })}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground text-xs">{t("bids.oweInFood")}</dt>
                      <dd className={cn(RED, "text-lg tabular-nums")}>{bidMoney(b.credit_cents, b.currency)}</dd>
                    </div>
                  </dl>
                  <div className="flex items-stretch gap-3">
                    <span className={cn(AMBER_BOX, "flex-1 py-3")}>{t("bids.placesCompeting", { count: b.places_count })}</span>
                    {acceptButton(b, true)}
                  </div>
                  {canAccept && b.fits === false ? <p className="text-status-red-foreground text-xs font-semibold">{t("bids.notEnough")}</p> : null}
                </li>
              ))}
            </ul>
            {/* From lg: the table. */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-border border-b">
                    {["Guest", "Guest pays", "Bonus now", t("bids.oweInFood"), t("bids.receiveNow"), "Places competing", "Time left", ""].map((h, i) => (
                      <th key={h || i} scope="col" className={cn(CELL, "text-muted-foreground text-xs font-semibold", i === 0 || i >= 5 ? "text-left" : "text-right")}>
                        {h ? h : <span className="sr-only">Accept</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {live.map((b) => (
                    <tr key={b.id}>
                      <th scope="row" className={cn(CELL, "text-left font-normal")}>
                        <button type="button" onClick={() => open(b.id)} className={cn("-m-1 rounded-md p-1 text-left", FOCUS_RING_CLASS)}>
                          <Guest bid={b} />
                        </button>
                      </th>
                      <td className={cn(CELL, "text-right tabular-nums")}>{bidMoney(b.amount_cents, b.currency)}</td>
                      <td className={cn(CELL, "text-right tabular-nums")}>
                        <span className="font-semibold">{pctLabel(b.bonus_bps)}</span>
                        <span className="text-muted-foreground block text-xs">{t("bids.falling")}</span>
                      </td>
                      <td className={cn(CELL, RED, "text-right tabular-nums")}>{bidMoney(b.credit_cents, b.currency)}</td>
                      <td className={cn(CELL, "text-right tabular-nums")}>
                        <span className={GREEN}>{bidMoney(b.amount_cents, b.currency)}</span>
                        <span className="text-muted-foreground block text-xs">{t("bids.feeMonthly", { amount: bidMoney(b.fee_cents, b.currency) })}</span>
                      </td>
                      <td className={CELL}>
                        <span className={AMBER_BOX}>{t("bids.places", { count: b.places_count })}</span>
                      </td>
                      <td className={cn(CELL, "font-semibold")}>{clock(b)}</td>
                      <td className={cn(CELL, "text-right")}>
                        <span className="flex flex-col items-end gap-1">
                          {acceptButton(b)}
                          {canAccept && b.fits === false ? <span className="text-status-red-foreground text-xs font-semibold">{t("bids.notEnough")}</span> : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </MonitorCard>

      {/* HISTORY */}
      <MonitorCard>
        <div className="border-border border-b px-4 py-3 sm:px-5">
          <h2 className="text-base font-semibold">History</h2>
        </div>
        {history.length === 0 ? (
          <MonitorEmpty text={t("bids.historyEmpty")} />
        ) : (
          <>
            <MonitorTable
              rows={history}
              rowKey={(b) => b.id}
              guestLabel="Guest"
              guest={(b, sub) => <Guest bid={b} sub={sub} />}
              columns={HISTORY_COLUMNS}
              timezone={BID_TIMEZONE}
              onOpen={(b) => open(b.id)}
            />
            <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm sm:px-5">
              <span className="text-muted-foreground">{t("bids.showing", { shown: history.length, total: historyTotal })}</span>
              {older.next ? (
                <button type="button" disabled={loadingOlder} onClick={() => void loadOlder()} className={cn(OUTLINED, FOCUS_RING_CLASS)}>
                  {loadingOlder ? "Loading…" : "Older"}
                </button>
              ) : null}
            </div>
          </>
        )}
      </MonitorCard>

      {accepting && acceptBidRow ? (
        <AcceptDialog
          key={accepting.id}
          bid={acceptBidRow}
          secondsLeft={left(acceptBidRow)}
          state={accepting.state}
          onAccept={() => void onAccept(acceptBidRow)}
          onClose={() => {
            if (accepting.state.kind !== "submitting") setAccepting(null);
          }}
        />
      ) : null}
      {openBid && !accepting ? <BidTicket bid={openBid} secondsLeft={openBid.status === "live" ? left(openBid) : null} onClose={close} /> : null}
    </div>
  );
}
