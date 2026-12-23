"use client";

// A Monitor row's modal (MESITA-5379): what the row is, and the links that used
// to sit on it.

import {
  customerHref,
  customerListHref,
  isRewardOnly,
  linkHref,
  type LinkKind,
  linkKindPage,
  linkLabel,
  type MonitorKind,
  type MonitorLink,
  type MonitorRow,
  NOUN,
  rowAmount,
  rowStatus,
  rowTicket,
  shortId,
  VOUCHER_INVOICE_LINE,
  voucherTicket,
  when,
} from "@/lib/monitor";
import { cn } from "@/lib/utils";
import { GuestAvatar } from "./GuestAvatar";
import { MONITOR_COLUMNS } from "@/lib/monitor-columns";
import { voucherKind } from "@/lib/ticket-desk";
import { CardBadge, CashBadge, CreditBadge, StatusBox, VisitBadge, VoucherBadge } from "./VoucherBadge";
import type { Icon } from "@phosphor-icons/react";
import {
  CoinsIcon,
  CreditCardIcon,
  ReceiptIcon,
  TicketIcon,
  UserCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { AccountLines, Line, type ModalAction, RowModal, SplitBarView } from "./RowModal";
import { useLanguage, useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

/** Every link wears its kind's icon (Pato: "USE ICONS ALWAYS"). */
const LINK_ICON: Record<LinkKind | "customer", Icon> = {
  customer: UserCircleIcon,
  visit: ReceiptIcon,
  payment: CreditCardIcon,
  voucher: TicketIcon,
  credit: CoinsIcon,
};

/** Each kind's own page, for "all their …". */
const KIND_PAGE: Record<MonitorKind, "visits" | "vouchers" | "gifts" | "money"> = {
  visits: "visits",
  vouchers: "vouchers",
  gifts: "gifts",
  payments: "money",
};

/** Where a row leads, for its modal's buttons (MESITA-5379: the row's links
 *  live in the modal): the guest's card, all their rows of this kind, the
 *  related rows (three of a kind, then "+N" to that page filtered to the
 *  guest), and the other guest on a gift. */
export function rowActions(placeId: string, kind: MonitorKind, row: MonitorRow): ModalAction[] {
  const a: ModalAction[] = [];
  if (row.customer) {
    // A guest seen only on their card has no customer card to open.
    if (kind !== "visits" || !isRewardOnly(row)) a.push({ key: "customer", href: customerHref(placeId, row.customer), label: word("monitor.label.customerCard"), icon: UserCircleIcon });
    a.push({ key: "theirs", href: customerListHref(placeId, KIND_PAGE[kind], row.customer), label: word("monitor.label.allTheir", { many: NOUN[kind].many }) });
  }
  const byKind = new Map<LinkKind, MonitorLink[]>();
  // A credit movement has no list, so its links have nowhere to land;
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
    a.push({ key: "other", href: customerHref(placeId, row.other_customer), label: word("monitor.label.sCard", { other: row.other }), icon: UserCircleIcon });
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

/** The row's badge: the voucher, the visit's status, how it was paid, or the gift. */
function RowBadge({ kind, row }: { kind: MonitorKind; row: MonitorRow }) {
  if (kind === "vouchers") return <VoucherBadge code={(row.payload.voucher as string | null) ?? null} kind={voucherKind(row.payload.voucher_kind)} />;
  if (kind === "visits") return <VisitBadge status={rowStatus(kind, row)} color={rowTicket(kind, row)?.color ?? "grey"} />;
  // Card, Cash or Credit, one badge per part (MESITA-4567, Pato: "payments
  // must include cash option").
  if (kind === "payments") return <MethodBadges row={row} />;
  return <CreditBadge kind="gift" voucher={(row.payload.voucher as string | null) ?? null} />;
}

/** One row's modal (MESITA-5379). It lists the row's own table columns and
 *  its big figure is rowAmount, the figure of the table's Amount, Total or
 *  Paid column (MESITA-6038), so the modal and the table never disagree. */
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
   *  row has no refund button; nobody refunds one (MESITA-7114). */
  note?: string | null;
  /** A voucher ticket's invoice line (MESITA-5876): the stored wording, in
   *  the owner's language; the default when the page carried none. */
  invoice?: string;
  onClose: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const name = row.guest ?? t("monitor.label.deletedGuest");
  const title = kind === "gifts" ? `${name} → ${row.other ?? (row.payload.status === "open" ? t("monitor.notTakenYet") : "—")}` : name;
  // A voucher is a ticket with a money split (MESITA-5606): two bars, then
  // every field. A row without the breakdown keeps the table's own lines.
  const voucher = kind === "vouchers" ? voucherTicket(row, timezone, t, language) : null;
  const lines = voucher
    ? voucher.fields.map((f) => (
        <Line key={f.label} label={f.label} value={f.status ? <StatusBox label={f.value} color={f.status} /> : f.value} />
      ))
    : MONITOR_COLUMNS[kind]
        .filter((c) => !c.csvOnly && c.id !== "when" && c.id !== "id" && !(kind === "gifts" && c.id === "to"))
        .map((c) => {
          const color = c.tone?.(row) ?? null;
          const text = c.text(row, timezone, language);
          return <Line key={c.label} label={c.group ? `${c.group} · ${c.label}` : c.label} value={color ? <StatusBox label={text} color={color} /> : text} />;
        });
  return (
    <RowModal
      face={<GuestAvatar face={row.customer ? (row.face ?? null) : null} size={40} />}
      title={title}
      badge={<RowBadge kind={kind} row={row} />}
      sub={when(row.at, timezone, language)}
      big={rowAmount(kind, row, t)}
      actions={rowActions(placeId, kind, row)}
      id={shortId(row.id)}
      onClose={onClose}
    >
      {voucher?.paid ? <SplitBarView bar={voucher.paid} /> : null}
      {voucher?.credits ? <SplitBarView bar={voucher.credits} /> : null}
      <dl className={cn("flex flex-col", (voucher?.paid || voucher?.credits) && "border-border mt-1 border-t pt-1")}>{lines}</dl>
      <AccountLines account={row.account} />
      {kind === "vouchers" && note ? <p className="text-muted-foreground border-border mt-2 border-t pt-3 text-ds-subhead">{note}</p> : null}
      {voucher ? <p className="text-muted-foreground pt-2 text-ds-subhead">{invoice}</p> : null}
    </RowModal>
  );
}
