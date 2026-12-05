"use client";

// One Monitor list (MESITA-4538, Pato: "SIMPLE LISTS. NOTHING ELSE … the
// lists have ids and those ids redirect to other tickets"; the row redrawn by
// MESITA-4554, Pato: "more friendly profile picture"). One card, newest first,
// 50 at a time with Older. A row reads like a contacts list: the guest's face,
// their name, one quiet line of what happened and when, small chips to the
// related rows; the amount and the row's own #ID on the right. No buttons on a
// row (Pato: "don't add button to refund"). The server names guests (masked)
// and refuses editors before this renders. Since MESITA-5379 a click on a row
// opens its modal, and the row's links live there.

import { useState } from "react";
import Link from "next/link";
import { useLivePage } from "@/lib/realtime/live-page";
import { FRESH_ROW } from "@/lib/realtime/live-merge";
import { Card } from "@/components/shell/Page";
import { listMonitor } from "@/lib/business-api";
import {
  customerHref,
  CURRENCY_MISSING,
  customerListHref,
  invoiceLine,
  linkHref,
  linkKindPage,
  linkLabel,
  NOUN,
  refundNote,
  rowAmount,
  rowDetail,
  rowStatus,
  rowTicket,
  shortId,
  statusWorthShowing,
  VOUCHER_INVOICE_LINE,
  voucherTicket,
  when,
  type LinkKind,
  type MonitorFilter,
  type MonitorKind,
  type MonitorLink,
  type MonitorPage,
  type MonitorRow,
} from "@/lib/monitor";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { GuestAvatar } from "./GuestAvatar";
import { MonitorTable } from "./MonitorTable";
import { MONITOR_COLUMNS, TABLE_KINDS, type TableKind } from "@/lib/monitor-columns";
import { CardBadge, CashBadge, CreditBadge, StatusBox, VisitBadge, VoucherBadge } from "./VoucherBadge";
import type { Icon } from "@phosphor-icons/react";
import { CoinsIcon, CreditCardIcon, ReceiptIcon, TicketIcon, TrayIcon, UserCircleIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { Line, OPENS, RowModal, SplitBarView, useOpenRow, type ModalAction } from "./RowModal";
import { attempt } from "@/lib/attempt";
import { useT } from "@/i18n/useT";
import type { TFunction } from "i18next";

/** The row grid every Monitor list shares: face · text · amount. */
export const ROW = "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-sm sm:px-5";
const META = "text-muted-foreground text-sm";

/** Every link wears its kind's icon (Pato: "USE ICONS ALWAYS"). */
const LINK_ICON: Record<LinkKind | "customer", Icon> = {
  customer: UserCircleIcon,
  visit: ReceiptIcon,
  payment: CreditCardIcon,
  voucher: TicketIcon,
  credit: CoinsIcon,
};

/** Each kind's own page, for "all their …". */
const KIND_PAGE: Record<MonitorKind, "visits" | "vouchers" | "gifts" | "money" | null> = {
  visits: "visits",
  vouchers: "vouchers",
  gifts: "gifts",
  payments: "money",
  credits: null,
};

/** Where a row leads, for its modal's buttons (MESITA-5379: the row's links
 *  live in the modal): the guest's card, all their rows of this kind, the
 *  related rows (three of a kind, then "+N" to that page filtered to the
 *  guest), and the other guest on a gift. */
export function rowActions(placeId: string, kind: MonitorKind, row: MonitorRow): ModalAction[] {
  const a: ModalAction[] = [];
  if (row.customer) {
    a.push({ key: "customer", href: customerHref(placeId, row.customer), label: "Customer card", icon: UserCircleIcon });
    const page = KIND_PAGE[kind];
    if (page) a.push({ key: "theirs", href: customerListHref(placeId, page, row.customer), label: `All their ${NOUN[kind].many}` });
  }
  const byKind = new Map<LinkKind, MonitorLink[]>();
  // Credits (MESITA-4555) have no list, so their links have nowhere to land;
  // a kind this app does not know (an old Story, MESITA-4641) neither.
  for (const l of row.links) if (l.kind !== "credit" && l.kind in LINK_ICON) byKind.set(l.kind, [...(byKind.get(l.kind) ?? []), l]);
  for (const [k, links] of byKind) {
    for (const l of links.slice(0, 3)) a.push({ key: `${k}${l.id}`, href: linkHref(placeId, l), label: linkLabel(l), icon: LINK_ICON[k] });
    const page = linkKindPage(k);
    if (links.length > 3 && page && row.customer) {
      a.push({ key: `${k}+`, href: customerListHref(placeId, page, row.customer), label: `+${links.length - 3}` });
    }
  }
  if (row.other_customer && row.other) {
    a.push({ key: "other", href: customerHref(placeId, row.other_customer), label: `${row.other}'s card`, icon: UserCircleIcon });
  }
  return a;
}

/** How a bill was paid: Card (through Stripe), Cash (the outside part, paid
 *  at the table), Credit; one badge per part that is not zero. */
function MethodBadges({ row }: { row: MonitorRow }) {
  const n = (k: string) => Number(row.payload[k] ?? 0);
  return (
    <>
      {n("card_cents") > 0 ? <CardBadge status="Card" /> : null}
      {n("outside_cents") > 0 ? <CashBadge /> : null}
      {n("credit_cents") > 0 ? <CreditBadge kind="credit" voucher={null} /> : null}
    </>
  );
}

/** The row's badge: the voucher, the visit's status, how it was paid, or the credit's kind. */
function RowBadge({ kind, row }: { kind: MonitorKind; row: MonitorRow }) {
  if (kind === "vouchers") return <VoucherBadge code={(row.payload.voucher as string | null) ?? null} />;
  if (kind === "visits") return <VisitBadge status={rowStatus(kind, row)} color={rowTicket(kind, row)?.color ?? "grey"} />;
  // Card, Cash or Credit, one badge per part (MESITA-4567, Pato: "payments
  // must include cash option").
  if (kind === "payments") return <MethodBadges row={row} />;
  return <CreditBadge kind={kind === "gifts" ? "gift" : String(row.payload.kind ?? "")} voucher={(row.payload.voucher as string | null) ?? null} />;
}

/** One row's modal (MESITA-5379). A table kind lists its own columns, so the
 *  modal and the table never disagree; the credit ledger lists its status and
 *  detail. */
export function MonitorRowModal({
  placeId,
  kind,
  row,
  timezone,
  note = null,
  invoice = VOUCHER_INVOICE_LINE.en,
  onClose,
}: {
  placeId: string;
  kind: MonitorKind;
  row: MonitorRow;
  timezone: string;
  /** A voucher row: the line where a refund would be (MESITA-5649). A voucher
   *  row has no refund button; only Mesita staff refund a voucher purchase. */
  note?: string | null;
  /** A voucher ticket's invoice line (MESITA-5876): the stored wording, in
   *  the owner's language; the default when the page carried none. */
  invoice?: string;
  onClose: () => void;
}) {
  const t = useT();
  const name = row.guest ?? "Deleted guest";
  const title = kind === "gifts" ? `${name} → ${row.other ?? (row.payload.status === "open" ? "not taken yet" : "—")}` : name;
  // A voucher is a ticket with a money split (MESITA-5606): two bars, then
  // every field. A row without the breakdown keeps the table's own lines.
  const voucher = kind === "vouchers" ? voucherTicket(row, timezone, t) : null;
  const lines = voucher
    ? voucher.fields.map((f) => (
        <Line key={f.label} label={f.label} value={f.status ? <StatusBox label={f.value} color={f.status} /> : f.value} />
      ))
    : TABLE_KINDS.includes(kind)
    ? MONITOR_COLUMNS[kind as TableKind]
        .filter((c) => c.label !== "When" && c.label !== "ID" && !(kind === "gifts" && c.label === "To"))
        .map((c) => {
          const color = c.tone?.(row) ?? null;
          const text = c.text(row, timezone);
          return <Line key={c.label} label={c.group ? `${c.group} · ${c.label}` : c.label} value={color ? <StatusBox label={text} color={color} /> : text} />;
        })
    : [
        <Line key="status" label="Status" value={rowStatus(kind, row)} />,
        ...(rowDetail(kind, row) ? [<Line key="detail" label="Detail" value={rowDetail(kind, row)} />] : []),
      ];
  return (
    <RowModal
      face={<GuestAvatar face={row.customer ? (row.face ?? null) : null} size={40} />}
      title={title}
      badge={<RowBadge kind={kind} row={row} />}
      sub={when(row.at, timezone)}
      big={rowAmount(kind, row, t)}
      actions={rowActions(placeId, kind, row)}
      id={shortId(row.id)}
      onClose={onClose}
    >
      {voucher?.paid ? <SplitBarView bar={voucher.paid} /> : null}
      {voucher?.credits ? <SplitBarView bar={voucher.credits} /> : null}
      <dl className={cn("flex flex-col", (voucher?.paid || voucher?.credits) && "border-border mt-1 border-t pt-1")}>{lines}</dl>
      {kind === "vouchers" && note ? <p className="text-muted-foreground border-border mt-2 border-t pt-3 text-sm">{note}</p> : null}
      {voucher ? <p className="text-muted-foreground pt-2 text-sm">{invoice}</p> : null}
    </RowModal>
  );
}

/** A list row (the credit ledger): face · name, badge, one quiet line · the
 *  amount. The whole row opens its modal; no links on it (MESITA-5379). */
export function MonitorRowItem({
  kind,
  row,
  timezone,
  onOpen,
  fresh = false,
}: {
  kind: MonitorKind;
  row: MonitorRow;
  timezone: string;
  onOpen: () => void;
  /** Just arrived over Realtime (MESITA-5806): marked for a moment. */
  fresh?: boolean;
}) {
  const t = useT();
  const detail = rowDetail(kind, row);
  const lead = statusWorthShowing(kind, row) ? rowStatus(kind, row) : null;
  const name = row.guest ?? "Deleted guest";
  return (
    <li id={row.id} className={cn(fresh && FRESH_ROW)}>
      <button type="button" onClick={onOpen} className={cn(ROW, OPENS, "w-full text-left")}>
        <GuestAvatar face={row.customer ? (row.face ?? null) : null} size={32} />
        {/* One line that wraps (Pato: "too big … make it cleaner"). */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("truncate font-medium", !row.customer && "text-muted-foreground")}>{name}</span>
          <RowBadge kind={kind} row={row} />
          <span className={META}>{[kind === "visits" ? null : lead, detail, when(row.at, timezone)].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="text-right">
          <span className="block font-semibold whitespace-nowrap tabular-nums">{rowAmount(kind, row, t)}</span>
          <span className="text-muted-foreground/70 block font-mono text-xs tabular-nums">{shortId(row.id)}</span>
        </span>
      </button>
    </li>
  );
}

/** A table's guest cell: the face and the name. The row opens the guest's
 *  links in its modal (MESITA-5379), so the name is not a link. */
export function GuestCell({ row }: { row: MonitorRow }) {
  const name = row.guest ?? "Deleted guest";
  return (
    <span className="flex items-center gap-2.5">
      <GuestAvatar face={row.customer ? (row.face ?? null) : null} size={28} />
      <span className={cn("max-w-[12rem] truncate font-medium", !row.customer && "text-muted-foreground")}>{name}</span>
    </span>
  );
}

/** "Showing Ana's visits" with a Show all button (MESITA-4683, Pato: "the
 *  show all button must be bigger and clearer, more visible"; an underlined
 *  word before). */
export function FilterBanner({ text, clearHref }: { text: string; clearHref: string }) {
  return (
    <div className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 sm:px-6">
      <p className="text-sm font-medium">{text}</p>
      <Link
        href={clearHref}
        className={cn(
          "bg-action-business text-action-business-foreground inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold hover:opacity-90",
          FOCUS_RING_CLASS,
        )}
      >
        <XIcon size={16} weight="bold" aria-hidden />
        Show all
      </Link>
    </div>
  );
}

/** A card's title row: the title on the left, one quiet action on the right. */
export function CardHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="border-border flex items-center justify-between gap-3 border-b px-5 py-3.5 sm:px-6">
      <h2 className="font-semibold">{title}</h2>
      {action}
    </div>
  );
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
    setPage({ ...r.data, rows: [...page.rows, ...r.data.rows] });
  }

  return (
    <div className="flex min-w-0 flex-col">
      {filtered ? (
        <FilterBanner
          text={filter.id ? t(`monitor.showingId.${kind}`, { id: shortId(filter.id) }) : t(`monitor.showingGuest.${kind}`, { guest })}
          clearHref={clearHref}
        />
      ) : null}
      {page.rows.length === 0 ? (
        <MonitorEmpty text={filtered ? t("monitor.emptyFiltered") : t(`monitor.empty.${kind}`)} />
      ) : TABLE_KINDS.includes(kind) ? (
        <MonitorTable
          placeId={placeId}
          rows={page.rows}
          rowKey={(row) => row.id}
          rowId={(row) => row.id}
          guestLabel={kind === "gifts" ? "From" : "Guest"}
          guest={(row) => <GuestCell row={row} />}
          columns={MONITOR_COLUMNS[kind as TableKind]}
          timezone={page.timezone}
          onOpen={(row) => modal.open(row.id)}
          fresh={(row) => fresh.has(row.id)}
        />
      ) : (
        <ul className="divide-border divide-y">
          {page.rows.map((row) => (
            <MonitorRowItem
              key={row.id}
              kind={kind}
              row={row}
              timezone={page.timezone}
              onOpen={() => modal.open(row.id)}
              fresh={fresh.has(row.id)}
            />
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
      {openRow ? (
        <MonitorRowModal
          placeId={placeId}
          kind={kind}
          row={openRow}
          timezone={page.timezone}
          // The modal opens on a click, so the browser's language is there to read.
          note={refundNote(page, typeof navigator === "undefined" ? null : navigator.language)}
          invoice={invoiceLine(page, typeof navigator === "undefined" ? null : navigator.language)}
          onClose={modal.close}
        />
      ) : null}
    </div>
  );
}

/** A failed list read in the owner's language: the missing-currency answer
 *  is the console's own sentence (MESITA-5832); anything else is the
 *  server's. */
export function monitorErrorText(t: TFunction, r: { error: string; code?: string | null }): string {
  return r.code === CURRENCY_MISSING ? t("monitor.currencyMissing") : r.error;
}

/** A Monitor row's key, for merging a re-read. */
function rowKeyOf(row: MonitorRow): string {
  return row.id;
}

/** The card every Monitor page wears around its list. */
export function MonitorCard({ children }: { children: React.ReactNode }) {
  return <Card className="flex min-w-0 flex-col overflow-hidden p-0 sm:p-0">{children}</Card>;
}

/** A list with no rows (MESITA-5673): one quiet glyph and one line, centred
 *  in the card, the same on every Monitor page. */
export function MonitorEmpty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="bg-muted text-muted-foreground grid size-11 place-items-center rounded-full">
        <TrayIcon size={20} aria-hidden />
      </span>
      <p className="text-muted-foreground max-w-sm text-sm">{text}</p>
    </div>
  );
}

/** The server refused or failed: the owner-only card, or what went wrong. A
 *  refusal is not an error, so it stays quiet; a failure wears the
 *  destructive tone (MESITA-5673). */
export function MonitorError({ code, error }: { code?: string | null; error: string }) {
  const t = useT();
  const owner = code === "owner_only" || code === "forbidden";
  return (
    <div className="flex flex-col gap-4 pb-8">
      <Card className={cn("flex items-start gap-3", !owner && "border-destructive/40 bg-destructive/5")}>
        {owner ? null : <WarningCircleIcon size={20} weight="fill" className="text-destructive mt-0.5 shrink-0" aria-hidden />}
        <div className="min-w-0">
          <p className={cn("font-semibold", !owner && "text-destructive")}>{owner ? t("monitor.ownerOnlyTitle") : t("monitor.failedTitle")}</p>
          <p className="text-muted-foreground mt-1 text-sm">{owner ? t("monitor.ownerOnlyBody") : monitorErrorText(t, { error, code })}</p>
        </div>
      </Card>
    </div>
  );
}
