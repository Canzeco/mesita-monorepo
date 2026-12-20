import { GuestAvatar, VisitBadge } from "@/components/badges";
import { DetailSheet, type DetailLine } from "@/components/detail-sheet";
import { StatGrid } from "@/components/stat-grid";

import type { BusinessT } from "../access/words";
import { visitsAnalytics } from "../monitor/api";
import { cancelNote, cancelReason, cents, collectedCents, count, isSplit, money, rowStatus, rowTicket, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";
import { guestLine, PhoneRows, RowFace, type PhoneRow } from "../monitor/phone-rows";
import { accountLines, accountRowLine } from "../monitor/row-account";

/** The closed row's total: the bill plus the tip, or the shares' sum on a
 *  split bill; nothing yet while the bill is not in. */
function total(row: MonitorRow, t: BusinessT): string {
  if (isSplit(row)) return money(cents(row, "shares_total_cents"), row.currency);
  if (cancelReason(row, t)) return row.payload.bill_cents == null ? t("monitor.noBill") : money(collectedCents(row), row.currency);
  return row.payload.bill_cents == null ? t("monitor.noBillYet") : money(collectedCents(row), row.currency);
}

function status(row: MonitorRow) {
  const color = rowTicket("visits", row)?.color ?? "grey";
  return { label: isSplit(row) ? `Split · ${cents(row, "shares")}` : rowStatus("visits", row), tone: color };
}

/** MONITOR › VISITS (web visits/page.tsx + VisitRows): every visit, its
 *  status, its total and how it was paid; ?id= and ?customer= filter. */
export function VisitsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "visits", { id, customer });
  const { t, lng, first, rows, open, timezone } = m;
  const a = !m.filtered && first ? visitsAnalytics.safeParse(first.analytics) : null;
  return (
    <MonitorPage tab="visits" {...m.pageProps}>
      {first ? (
        <>
          {a?.success ? (
            <StatGrid
              stats={[
                { label: "Visits", value: count(a.data.visits), note: t("monitor.note.visits") },
                { label: "Bills", value: money(a.data.billed_cents, first.currency), note: t("monitor.note.bills") },
                { label: "Paid in credit", value: a.data.credit_cents === undefined ? "—" : money(a.data.credit_cents, first.currency), note: t("monitor.note.paidInCredit") },
                { label: "Tips", value: money(a.data.tips_cents, first.currency), note: t("monitor.note.tips") },
              ]}
            />
          ) : null}
          <MonitorCard>
            {m.head}
            {m.banner}
            {rows.length === 0 ? (
              <MonitorEmpty text={m.emptyText} />
            ) : (
              <PhoneRows rows={rows} describe={(row) => visitRow(row, timezone, lng, m.accounts)} fresh={(row) => m.fresh.has(row.id)} onOpen={m.openRow} />
            )}
            {m.foot}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<VisitBadge status={status(open)} />}
          sub={[when(open.at, timezone, lng), open.payload.ticket ? `Ticket ${String(open.payload.ticket)}` : null].filter(Boolean).join(" · ")}
          figure={total(open, t)}
          struck={cancelReason(open, t) !== null}
          lines={[...breakdown(open, t), ...accountLines(open.account)]}
          actions={m.actions(open)}
          id={`Visit ${shortId(open.id)}`}
        />
      ) : null}
    </MonitorPage>
  );
}

/** The visit sheet's lines (web VisitBreakdown): split, cancelled, or paid. */
function breakdown(row: MonitorRow, t: BusinessT): DetailLine[] {
  const part = (k: string) => (cents(row, k) > 0 ? money(cents(row, k), row.currency) : "—");
  const cashback: DetailLine[] = cents(row, "cashback_cents") > 0 ? [{ label: "Cashback earned", value: part("cashback_cents"), muted: true }] : [];
  if (isSplit(row)) {
    return [
      { label: "Shares", value: String(cents(row, "shares")) },
      { label: "Tip", value: part("tip_cents") },
      ...cashback,
      { label: "Total", value: money(cents(row, "shares_total_cents"), row.currency), strong: true, rule: true },
    ];
  }
  const billed = row.payload.bill_cents != null;
  const bill = billed ? money(cents(row, "bill_cents"), row.currency) : "—";
  const why = cancelReason(row, t);
  if (why) {
    const note = cancelNote(row, t);
    return [
      { label: "Why", value: why },
      ...(note ? [{ label: "Note", value: note, muted: true }] : []),
      { label: "Bill", value: bill },
      { label: "Tip", value: part("tip_cents") },
      { label: "Collected", value: "Nothing", strong: true, rule: true },
    ];
  }
  return [
    { label: "Bill", value: bill },
    { label: "Tip", value: part("tip_cents") },
    { label: "Outside Mesita", value: part("outside_cents") },
    { label: "Card in Mesita", value: part("card_cents") },
    { label: "Credit in Mesita", value: part("credit_cents") },
    ...cashback,
    { label: "Total", value: billed ? money(collectedCents(row), row.currency) : "—", strong: true, rule: true },
  ];
}

/** One visit as the web's phone row (MESITA-6550/6551): the face, the name
 *  and "#code · when"; the total and the status box on the right; Outside
 *  Mesita, In Mesita · Card, In Mesita · Credit, Tip and ID as lines under it. */
function visitRow(row: MonitorRow, timezone: string, lng: string, accounts: number | undefined): PhoneRow {
  const split = isSplit(row);
  const dash = (k: string) => (split || cents(row, k) <= 0 ? "—" : money(cents(row, k), row.currency));
  return {
    key: row.id,
    face: <RowFace face={row.face} customer={row.customer} />,
    name: row.guest ?? "Deleted guest",
    quiet: !row.customer,
    sub: guestLine(row.customer, when(row.at, timezone, lng)),
    main: split ? money(cents(row, "shares_total_cents"), row.currency) : row.payload.bill_cents == null ? "—" : money(collectedCents(row), row.currency),
    status: status(row),
    lines: [
      { label: "Outside Mesita", value: dash("outside_cents"), numeric: true },
      { label: "In Mesita · Card", value: dash("card_cents"), numeric: true },
      { label: "In Mesita · Credit", value: dash("credit_cents"), numeric: true },
      { label: "Tip", value: cents(row, "tip_cents") > 0 ? money(cents(row, "tip_cents"), row.currency) : "—", numeric: true },
      ...accountRowLine(row, accounts),
      { label: "ID", value: shortId(row.id), mono: true },
    ],
  };
}
