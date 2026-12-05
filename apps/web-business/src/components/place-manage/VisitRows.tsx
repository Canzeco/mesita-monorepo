"use client";

// Visits as rows (MESITA-4732, design review 2026-11-23: "Visits is rows, not
// a table"). A row reads guest · status, then time · reason · waiter, the
// total on the right, and under them how the bill was paid: card, cash,
// credit, each with its amount (design pass MESITA-5781); a click opens its
// modal (MESITA-5379; it expanded in place before) with the bill's breakdown
// (bill, tip, card, cash, credit, cashback), the ticket, the waiter and the
// visit's id, and buttons to the guest and the rows it links to. Same data,
// filters (?id=, ?customer=) and Older paging as every Monitor list; the
// server names guests (masked).

import { useState } from "react";
import { listMonitor } from "@/lib/business-api";
import {
  cancelReason,
  money,
  rowStatus,
  rowTicket,
  shortId,
  when,
  waiterName,
  type MonitorFilter,
  type MonitorPage,
  type MonitorRow,
} from "@/lib/monitor";
import { collectedCents } from "@/lib/monitor-columns";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import type { Icon } from "@phosphor-icons/react";
import { CoinsIcon, CreditCardIcon, MoneyIcon } from "@phosphor-icons/react/dist/ssr";
import { GuestAvatar } from "./GuestAvatar";
import { FilterBanner, MonitorEmpty, monitorErrorText, rowActions } from "./MonitorList";
import { VisitBadge } from "./VoucherBadge";
import { OPENS, RowModal, useOpenRow } from "./RowModal";
import { VisitBreakdown } from "./VisitBreakdown";
import { attempt } from "@/lib/attempt";
import { useLivePage } from "@/lib/realtime/live-page";
import { FRESH_ROW } from "@/lib/realtime/live-merge";
import { useLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";

const n = (row: MonitorRow, k: string) => Number(row.payload[k] ?? 0);
const isSplit = (row: MonitorRow) => row.payload.split === true;

/** The closed row's total: the bill plus the tip, or the shares' sum on a
 *  split bill; nothing yet while the bill is not in. */
function total(row: MonitorRow, t: TFunction): string {
  if (isSplit(row)) return money(n(row, "shares_total_cents"), row.currency);
  // Cancelled (MESITA-5275): the bill it was for, said as nothing collected.
  if (cancelReason(row)) return row.payload.bill_cents == null ? t("monitor.noBill") : money(collectedCents(row), row.currency);
  return row.payload.bill_cents == null ? t("monitor.noBillYet") : money(collectedCents(row), row.currency);
}

function status(row: MonitorRow): string {
  return isSplit(row) ? `Split · ${n(row, "shares")}` : rowStatus("visits", row);
}

/** How the bill was paid (MESITA-5781): card, cash, credit, the parts the
 *  server sent that are not zero, each with its icon and its amount in the
 *  row's currency. None on a split bill (its shares say it) or a cancelled
 *  one (nothing was collected). */
const METHODS: Array<{ key: string; label: string; icon: Icon }> = [
  { key: "card_cents", label: "Card", icon: CreditCardIcon },
  { key: "outside_cents", label: "Cash", icon: MoneyIcon },
  { key: "credit_cents", label: "Credit", icon: CoinsIcon },
];

function PaidWith({ row }: { row: MonitorRow }) {
  if (isSplit(row) || cancelReason(row)) return null;
  const parts = METHODS.filter((m) => n(row, m.key) > 0);
  if (parts.length === 0) return null;
  return (
    <span className="text-muted-foreground col-span-2 col-start-2 flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 pt-1 text-xs">
      <span className="sr-only">Paid with</span>
      {parts.map(({ key, label, icon: Mark }) => (
        <span key={key} className="inline-flex items-center gap-1 whitespace-nowrap">
          <Mark size={12} weight="fill" aria-hidden />
          {label}
          <span className="text-foreground font-medium tabular-nums">{money(n(row, key), row.currency)}</span>
        </span>
      ))}
    </span>
  );
}

function VisitRow({ row, timezone, onOpen, fresh }: { row: MonitorRow; timezone: string; onOpen: () => void; fresh: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const name = row.guest ?? "Deleted guest";
  const why = cancelReason(row, t);
  // An amount is struck through on a cancelled bill; a word ("No bill yet") is
  // never an amount, so it is never struck and reads quiet.
  const amount = isSplit(row) || row.payload.bill_cents != null;
  return (
    <li id={row.id} className={cn(fresh && FRESH_ROW)}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(OPENS, "grid w-full grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-left text-sm sm:px-5")}
      >
        <GuestAvatar face={row.customer ? (row.face ?? null) : null} size={32} />
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("min-w-0 truncate font-medium", !row.customer && "text-muted-foreground")}>{name}</span>
            <VisitBadge status={status(row)} color={rowTicket("visits", row)?.color ?? "grey"} />
          </span>
          {/* MESITA-5799: the waiter who handled it, when a code was entered;
              a cancelled visit's reason reads first after the time. */}
          <span className="text-muted-foreground text-xs break-words sm:text-sm">
            {[when(row.at, timezone, language), why, waiterName(row)].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span
          className={cn(
            "self-start pt-0.5 text-right whitespace-nowrap tabular-nums",
            amount ? "font-semibold" : "text-muted-foreground text-xs sm:text-sm",
            amount && why && "text-muted-foreground font-medium line-through",
          )}
        >
          {total(row, t)}
        </span>
        <PaidWith row={row} />
      </button>
    </li>
  );
}

/** One visit's modal: who and when, the total, the breakdown, where to go next. */
function VisitModal({ placeId, row, timezone, onClose }: { placeId: string; row: MonitorRow; timezone: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const ticket = row.payload.ticket ? `Ticket ${String(row.payload.ticket)}` : null;
  const why = cancelReason(row, t);
  return (
    <RowModal
      face={<GuestAvatar face={row.customer ? (row.face ?? null) : null} size={40} />}
      title={row.guest ?? "Deleted guest"}
      badge={<VisitBadge status={status(row)} color={rowTicket("visits", row)?.color ?? "grey"} />}
      sub={[when(row.at, timezone, language), ticket].filter(Boolean).join(" · ")}
      big={total(row, t)}
      strike={why !== null}
      actions={rowActions(placeId, "visits", row)}
      id={`Visit ${shortId(row.id)}`}
      onClose={onClose}
    >
      <VisitBreakdown row={row} t={t} />
    </RowModal>
  );
}

function visitKey(row: MonitorRow): string {
  return row.id;
}

export function VisitRows({
  placeId,
  initial,
  filter = {},
  clearHref,
}: {
  placeId: string;
  initial: MonitorPage;
  filter?: MonitorFilter;
  /** The unfiltered page, for Show all. */
  clearHref: string;
}) {
  // MESITA-5806: the server's re-read on a place event lands here in place.
  const { page, setPage, fresh } = useLivePage(initial, visitKey);
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filtered = Boolean(filter.id || filter.customer);
  const guest = filter.customer ? (page.rows.find((r) => r.customer === filter.customer)?.guest ?? t("monitor.thisGuest")) : null;
  // A ?id= deep link lands on its visit open: the visit's own id in any case,
  // or the one row a linked id (a payment's) found.
  const wanted = filter.id?.toLowerCase() ?? null;
  const deep = wanted ? (initial.rows.find((r) => r.id.toLowerCase() === wanted) ?? (initial.rows.length === 1 ? initial.rows[0] : null)) : null;
  const modal = useOpenRow(deep?.id ?? null);
  const openRow = modal.openId ? page.rows.find((r) => r.id === modal.openId) : undefined;

  async function older() {
    if (!page.next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listMonitor(placeId, "visits", filter, page.next));
    setBusy(false);
    if (!r.ok) return setError(monitorErrorText(t, r));
    setPage({ ...r.data, rows: [...page.rows, ...r.data.rows] });
  }

  return (
    <div className="flex min-w-0 flex-col">
      {filtered ? (
        <FilterBanner
          text={filter.id ? t("monitor.showingId.visits", { id: shortId(filter.id) }) : t("monitor.showingGuest.visits", { guest })}
          clearHref={clearHref}
        />
      ) : null}
      {page.rows.length === 0 ? (
        <MonitorEmpty text={filtered ? t("monitor.emptyFiltered") : t("monitor.empty.visits")} />
      ) : (
        <ul className="divide-border divide-y">
          {page.rows.map((row) => (
            <VisitRow key={row.id} row={row} timezone={page.timezone} onOpen={() => modal.open(row.id)} fresh={fresh.has(row.id)} />
          ))}
        </ul>
      )}
      {error ? <p className={cn(ERROR_BOX_CLASS, "mx-5 my-3 sm:mx-6")}>{error}</p> : null}
      {page.next ? (
        <button
          type="button"
          className={cn("text-muted-foreground hover:text-foreground hover:bg-muted/40 border-border min-h-11 border-t px-5 py-3 text-left text-sm font-semibold sm:px-6", FOCUS_RING_CLASS)}
          disabled={busy}
          onClick={() => void older()}
        >
          {busy ? "Loading…" : "Older"}
        </button>
      ) : null}
      {openRow ? <VisitModal placeId={placeId} row={openRow} timezone={page.timezone} onClose={modal.close} /> : null}
    </div>
  );
}
