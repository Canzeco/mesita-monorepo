"use client";

// Visits as rows (MESITA-4732, design review 2026-11-23: "Visits is rows, not
// a table"). A row reads guest · time · status · total, with a short "$X in
// credit" line when credit paid part of the bill; a click opens its modal
// (MESITA-5379; it expanded in place before) with the bill's breakdown (bill,
// tip, card, cash, credit, cashback), the ticket, the waiter and the visit's
// id, and buttons to the guest and the rows it links to. No
// payment chips: a visit's bill is paid by credit or cash, which Payments
// (card charges only) does not list. Same data, filters (?id=, ?customer=) and Older
// paging as every Monitor list; the server names guests (masked).

import { useState } from "react";
import { listMonitor } from "@/lib/business-api";
import {
  cancelReason,
  EMPTY,
  money,
  NOUN,
  rowStatus,
  rowTicket,
  shortId,
  when,
  type MonitorFilter,
  type MonitorPage,
  type MonitorRow,
} from "@/lib/monitor";
import { collectedCents } from "@/lib/monitor-columns";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { GuestAvatar } from "./GuestAvatar";
import { FilterBanner, rowActions } from "./MonitorList";
import { VisitBadge } from "./VoucherBadge";
import { Line, OPENS, RowModal, useOpenRow } from "./RowModal";
import { attempt } from "@/lib/attempt";
import { useLivePage } from "@/lib/realtime/live-page";
import { FRESH_ROW } from "@/lib/realtime/live-merge";

const n = (row: MonitorRow, k: string) => Number(row.payload[k] ?? 0);
const isSplit = (row: MonitorRow) => row.payload.split === true;

/** The closed row's total: the bill plus the tip, or the shares' sum on a
 *  split bill; nothing yet while the bill is not in. */
function total(row: MonitorRow): string {
  if (isSplit(row)) return money(n(row, "shares_total_cents"), row.currency);
  // Cancelled (MESITA-5275): the bill it was for, said as nothing collected.
  if (cancelReason(row)) return row.payload.bill_cents == null ? "No bill" : money(collectedCents(row), row.currency);
  return row.payload.bill_cents == null ? "No bill yet" : money(collectedCents(row), row.currency);
}

function status(row: MonitorRow): string {
  return isSplit(row) ? `Split · ${n(row, "shares")}` : rowStatus("visits", row);
}

/** The bill's breakdown, every part the server sent; a zero part reads "—". */
function Breakdown({ row }: { row: MonitorRow }) {
  const part = (k: string) => (n(row, k) > 0 ? money(n(row, k), row.currency) : "—");
  if (isSplit(row)) {
    return (
      <dl className="flex flex-col">
        <Line label="Shares" value={String(n(row, "shares"))} />
        <Line label="Tip" value={part("tip_cents")} />
        <Line label="Cashback earned" value={part("cashback_cents")} muted />
        <Line label="Total" value={money(n(row, "shares_total_cents"), row.currency)} strong top />
      </dl>
    );
  }
  const billed = row.payload.bill_cents != null;
  const why = cancelReason(row);
  if (why) {
    return (
      <dl className="flex flex-col">
        <Line label="Why" value={why} />
        <Line label="Bill" value={billed ? money(n(row, "bill_cents"), row.currency) : "—"} />
        <Line label="Tip" value={part("tip_cents")} />
        <Line label="Collected" value="Nothing" strong top />
      </dl>
    );
  }
  return (
    <dl className="flex flex-col">
      <Line label="Bill" value={billed ? money(n(row, "bill_cents"), row.currency) : "—"} />
      <Line label="Tip" value={part("tip_cents")} />
      {n(row, "card_cents") > 0 ? <Line label="Card" value={part("card_cents")} /> : null}
      <Line label="Cash" value={part("outside_cents")} />
      <Line label="Credit" value={part("credit_cents")} />
      <Line label="Cashback earned" value={part("cashback_cents")} muted />
      <Line label="Total" value={billed ? money(collectedCents(row), row.currency) : "—"} strong top />
    </dl>
  );
}

function VisitRow({ row, timezone, onOpen, fresh }: { row: MonitorRow; timezone: string; onOpen: () => void; fresh: boolean }) {
  const name = row.guest ?? "Deleted guest";
  const credit = isSplit(row) ? 0 : n(row, "credit_cents");
  const why = cancelReason(row);
  return (
    <li id={row.id} className={cn(fresh && FRESH_ROW)}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(OPENS, "grid w-full grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-left text-sm sm:px-5")}
      >
        <GuestAvatar face={row.customer ? (row.face ?? null) : null} size={32} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("truncate font-medium", !row.customer && "text-muted-foreground")}>{name}</span>
            <VisitBadge status={status(row)} color={rowTicket("visits", row)?.color ?? "grey"} />
          </span>
          <span className="text-muted-foreground text-sm">{why ? `${when(row.at, timezone)} · ${why}` : when(row.at, timezone)}</span>
        </span>
        <span className="flex flex-col items-end">
          <span className={cn("font-semibold whitespace-nowrap tabular-nums", why && "text-muted-foreground line-through")}>{total(row)}</span>
          {credit > 0 ? <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">{money(credit, row.currency)} in credit</span> : null}
        </span>
      </button>
    </li>
  );
}

/** One visit's modal: who and when, the total, the breakdown, where to go next. */
function VisitModal({ placeId, row, timezone, onClose }: { placeId: string; row: MonitorRow; timezone: string; onClose: () => void }) {
  const ticket = row.payload.ticket ? `Ticket ${String(row.payload.ticket)}` : null;
  const why = cancelReason(row);
  return (
    <RowModal
      face={<GuestAvatar face={row.customer ? (row.face ?? null) : null} size={40} />}
      title={row.guest ?? "Deleted guest"}
      badge={<VisitBadge status={status(row)} color={rowTicket("visits", row)?.color ?? "grey"} />}
      sub={[when(row.at, timezone), ticket].filter(Boolean).join(" · ")}
      big={total(row)}
      strike={why !== null}
      actions={rowActions(placeId, "visits", row)}
      id={`Visit ${shortId(row.id)}`}
      onClose={onClose}
    >
      <Breakdown row={row} />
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filtered = Boolean(filter.id || filter.customer);
  const guest = filter.customer ? (page.rows.find((r) => r.customer === filter.customer)?.guest ?? "this guest") : null;
  const noun = NOUN.visits;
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
    if (!r.ok) return setError(r.error);
    setPage({ ...r.data, rows: [...page.rows, ...r.data.rows] });
  }

  return (
    <div className="flex min-w-0 flex-col">
      {filtered ? (
        <FilterBanner
          text={filter.id ? `Showing ${noun.one} ${shortId(filter.id)}` : `Showing ${guest}'s ${noun.many}`}
          clearHref={clearHref}
        />
      ) : null}
      {page.rows.length === 0 ? (
        <p className="text-muted-foreground px-5 py-6 text-sm sm:px-6">{filtered ? "Nothing matches this filter." : EMPTY.visits}</p>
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
          className="text-muted-foreground hover:text-foreground border-border border-t px-5 py-3 text-left text-sm font-semibold sm:px-6"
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
