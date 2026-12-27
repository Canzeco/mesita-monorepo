"use client";

// Visits (MESITA-4732; Bills from MESITA-7750 to MESITA-8065). One row a
// visit: the bill and, where Rewards is on, what the visit did on the guest's
// card ("4 of 7 · Story"); a stamp on a day with no paid bill is a row of its
// own. Since MESITA-6549 the Monitor pattern's one table:
// Guest · When · Bill (Cash · Credit) · Tip · Total · ID · Status, title and
// count on top, "Showing N of M" and Older at the bottom. A row still opens as
// a row (MESITA-4732): a click opens its
// modal (MESITA-5379; it expanded in place before) with the bill's breakdown
// (bill, tip, card, cash, credit, cashback), the ticket and the
// visit's id, and buttons to the guest and the rows it links to. Same data,
// filters (?id=, ?customer=) and Older paging as every Monitor list; the
// server names guests (masked).

import { useState } from "react";
import { listMonitor } from "@/lib/api/monitor";
import {
  cancelReason,
  cardPartText,
  collectedCents,
  isStampOnly,
  isSplit,
  money,
  payloadNumber,
  rowStatus,
  rowTicket,
  shortId,
  when,
  type MonitorFilter,
  type MonitorPage,
  type MonitorRow,
} from "@/lib/monitor";
import { GuestAvatar } from "./GuestAvatar";
import {
  FilterBanner,
  knownTotal,
  MonitorEmpty,
  monitorErrorText,
  TableFoot,
  TableHead,
} from "./MonitorFrame";
import { GuestCell } from "./GuestCell";
import { rowActions } from "./MonitorRowModal";
import { serverTotal } from "./MonitorList";
import { MonitorTable } from "./MonitorTable";
import { MONITOR_COLUMNS, withCardPart } from "@/lib/monitor-columns";
import { VisitBadge } from "./VoucherBadge";
import { AccountLines, RowModal, useOpenRow } from "./RowModal";
import { VisitBreakdown } from "./VisitBreakdown";
import { attempt } from "@/lib/attempt";
import { withAccount } from "@/lib/row-account";
import { useLivePage } from "@/lib/realtime/live-page";
import { useLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";


/** The closed row's total: the bill plus the tip, or the shares' sum on a
 *  split bill; nothing yet while the bill is not in. */
function total(row: MonitorRow, t: TFunction): string {
  // MESITA-8065: a stamp alone says what it did on the card.
  if (isStampOnly(row)) return cardPartText(row);
  if (isSplit(row)) return money(payloadNumber(row, "shares_total_cents"), row.currency);
  // Cancelled (MESITA-5275): the bill it was for, said as nothing collected.
  if (cancelReason(row)) return row.payload.bill_cents == null ? t("monitor.noBill") : money(collectedCents(row), row.currency);
  return row.payload.bill_cents == null ? t("monitor.noBillYet") : money(collectedCents(row), row.currency);
}

function status(row: MonitorRow): string {
  return isSplit(row) ? `Split · ${payloadNumber(row, "shares")}` : rowStatus("visits", row);
}

/** One visit's modal: who and when, the total, the breakdown, where to go next. */
function VisitModal({ placeId, row, timezone, onClose }: { placeId: string; row: MonitorRow; timezone: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const ticket = row.payload.ticket ? t("monitor.label.ticket", { ticket: String(row.payload.ticket) }) : null;
  const why = cancelReason(row, t);
  return (
    <RowModal
      face={<GuestAvatar face={row.customer ? (row.face ?? null) : null} size={40} />}
      title={row.guest ?? t("monitor.label.deletedGuest")}
      badge={<VisitBadge status={status(row)} color={rowTicket("visits", row)?.color ?? "grey"} />}
      sub={[when(row.at, timezone, language), ticket].filter(Boolean).join(" · ")}
      big={total(row, t)}
      strike={why !== null}
      actions={rowActions(placeId, "visits", row)}
      id={`${isStampOnly(row) ? t("monitor.label.visit") : "Bill"} ${shortId(row.id)}`}
      onClose={onClose}
    >
      <VisitBreakdown row={row} t={t} />
      <AccountLines account={row.account} />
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
    // A later page carries no numbers: keep the first page's, for the count.
    setPage({ ...r.data, analytics: page.analytics, accounts: page.accounts, rewards: page.rewards, rows: [...page.rows, ...r.data.rows] });
  }

  // MESITA-8065: the server's count is of bills; with stamps among the rows
  // the list counts what it shows.
  const total = knownTotal(page.rewards ? null : serverTotal("visits", page), page.rows.length, Boolean(page.next));
  return (
    <div className="flex min-w-0 flex-col">
      <TableHead title={t(page.rewards ? "common.label.visits" : "common.label.bills")} total={total} />
      {filtered ? (
        <FilterBanner
          text={filter.id ? t("monitor.showingId.visits", { id: shortId(filter.id) }) : t("monitor.showingGuest.visits", { guest })}
          clearHref={clearHref}
        />
      ) : null}
      {page.rows.length === 0 ? (
        <MonitorEmpty text={filtered ? t("monitor.emptyFiltered") : t("monitor.empty.visits")} />
      ) : (
        <MonitorTable
          rows={page.rows}
          rowKey={(row) => row.id}
          rowId={(row) => row.id}
          guestLabel="Guest"
          guest={(row, sub) => <GuestCell row={row} sub={sub} />}
          columns={withAccount(withCardPart(MONITOR_COLUMNS.visits, page.rewards), page.accounts)}
          timezone={page.timezone}
          onOpen={(row) => modal.open(row.id)}
          fresh={(row) => fresh.has(row.id)}
        />
      )}
      <TableFoot shown={page.rows.length} total={total} more={Boolean(page.next)} busy={busy} error={error} onOlder={() => void older()} />
      {openRow ? <VisitModal placeId={placeId} row={openRow} timezone={page.timezone} onClose={modal.close} /> : null}
    </div>
  );
}
