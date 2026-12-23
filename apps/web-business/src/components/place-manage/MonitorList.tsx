"use client";

// One Monitor list (MESITA-4538, Pato: "SIMPLE LISTS. NOTHING ELSE … the
// lists have ids and those ids redirect to other tickets"). One card, newest
// first, 50 at a time with Older; every kind is a table (MESITA-4682). The
// card has a title and count on top (MESITA-6549) and "Showing N of M" with Older at the bottom, on
// every Monitor page. No buttons on a row (Pato:
// "don't add button to refund"). The server names guests (masked) and refuses
// editors before this renders. Since MESITA-5379 a click on a row opens its
// modal, and the row's links live there.

import { useState } from "react";
import { useLivePage } from "@/lib/realtime/live-page";
import { listMonitor } from "@/lib/api/monitor";
import {
  invoiceLine,
  type MonitorFilter,
  type MonitorKind,
  type MonitorPage,
  type MonitorRow,
  refundNote,
  shortId,
} from "@/lib/monitor";
import { MonitorTable } from "./MonitorTable";
import { MONITOR_COLUMNS } from "@/lib/monitor-columns";
import { useOpenRow } from "./RowModal";
import { attempt } from "@/lib/attempt";
import { withAccount } from "@/lib/row-account";
import { useLanguage, useT } from "@/i18n/useT";
import { word } from "@/i18n/word";
import {
  FilterBanner,
  knownTotal,
  MonitorEmpty,
  monitorErrorText,
  TableFoot,
  TableHead,
} from "./MonitorFrame";
import { MonitorRowModal } from "./MonitorRowModal";
import { GiftCell, GuestCell } from "./GuestCell";

/** The row grid every Monitor list shares: face · text · amount. */
export const ROW = "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-ds-subhead sm:px-5";

/** Each Monitor kind's table title (MESITA-6549). */
const TABLE_TITLE: Record<MonitorKind, string> = {
  get visits() { return word("common.label.visits"); },
  get vouchers() { return word("common.label.vouchers"); },
  get gifts() { return word("common.label.gifts"); },
  get payments() { return word("common.label.cardPayments"); },
};

/** The server's whole count for a kind, from its numbers on the first,
 *  unfiltered page (MESITA-6549). Card payments carry none. */
export function serverTotal(kind: MonitorKind, page: MonitorPage): number | null {
  // The number counts bills; a list with reward visits has more rows.
  if (page.rewards) return null;
  const a = page.analytics as Record<string, unknown> | undefined;
  if (!a) return null;
  const key = kind === "visits" ? "visits" : kind === "vouchers" ? "vouchers" : kind === "gifts" ? "gifts" : null;
  const v = key ? a[key] : null;
  return typeof v === "number" ? v : null;
}

export function MonitorList({
  placeId,
  kind,
  initial,
  filter = {},
  clearHref,
}: {
  placeId: string;
  kind: MonitorKind;
  initial: MonitorPage;
  filter?: MonitorFilter;
  /** The unfiltered page, for Show all. */
  clearHref: string;
}) {
  // MESITA-5806: the server's re-read on a place event lands here in place.
  const { page, setPage, fresh } = useLivePage(initial, rowKeyOf);
  const t = useT();
  const { language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filtered = Boolean(filter.id || filter.customer);
  const guest = filter.customer ? (page.rows.find((r) => r.customer === filter.customer)?.guest ?? t("monitor.thisGuest")) : null;
  // A ?id= deep link opens its row: the row's own id, or the one row a linked id found.
  const wanted = filter.id?.toLowerCase() ?? null;
  const deep = wanted ? (initial.rows.find((r) => r.id.toLowerCase() === wanted) ?? (initial.rows.length === 1 ? initial.rows[0] : null)) : null;
  const modal = useOpenRow(deep?.id ?? null);
  const openRow = modal.openId ? page.rows.find((r) => r.id === modal.openId) : undefined;

  async function older() {
    if (!page.next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listMonitor(placeId, kind, filter, page.next));
    setBusy(false);
    if (!r.ok) return setError(monitorErrorText(t, r));
    // A later page carries no numbers: keep the first page's, for the count.
    setPage({ ...r.data, analytics: page.analytics, accounts: page.accounts, rows: [...page.rows, ...r.data.rows] });
  }

  return (
    <div className="flex min-w-0 flex-col">
      <TableHead title={TABLE_TITLE[kind]} total={knownTotal(serverTotal(kind, page), page.rows.length, Boolean(page.next))} />
      {filtered ? (
        <FilterBanner
          text={filter.id ? t(`monitor.showingId.${kind}`, { id: shortId(filter.id) }) : t(`monitor.showingGuest.${kind}`, { guest })}
          clearHref={clearHref}
        />
      ) : null}
      {page.rows.length === 0 ? (
        <MonitorEmpty text={filtered ? t("monitor.emptyFiltered") : t(`monitor.empty.${kind}`)} />
      ) : (
        <MonitorTable
          rows={page.rows}
          rowKey={(row) => row.id}
          rowId={(row) => row.id}
          guestLabel={kind === "gifts" ? "From" : "Guest"}
          guest={(row, sub) => (kind === "gifts" && sub !== undefined ? <GiftCell row={row} sub={sub} /> : <GuestCell row={row} sub={sub} />)}
          columns={withAccount(MONITOR_COLUMNS[kind], page.accounts)}
          // A gift's two faces overlap: 28 + 20 px, then the gap.
          indent={kind === "gifts" ? 58 : undefined}
          timezone={page.timezone}
          onOpen={(row) => modal.open(row.id)}
          fresh={(row) => fresh.has(row.id)}
        />
      )}
      <TableFoot
        shown={page.rows.length}
        total={knownTotal(serverTotal(kind, page), page.rows.length, Boolean(page.next))}
        more={Boolean(page.next)}
        busy={busy}
        error={error}
        onOlder={() => void older()}
      />
      {openRow ? (
        <MonitorRowModal
          placeId={placeId}
          kind={kind}
          row={openRow}
          timezone={page.timezone}
          // The console's language (MESITA-5954); a stored line has en and es only.
          note={refundNote(page, language)}
          invoice={invoiceLine(page, language)}
          onClose={modal.close}
        />
      ) : null}
    </div>
  );
}

/** A Monitor row's key, for merging a re-read. */
function rowKeyOf(row: MonitorRow): string {
  return row.id;
}
