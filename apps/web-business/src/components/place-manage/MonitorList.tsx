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
import Link from "next/link";
import { useLivePage } from "@/lib/realtime/live-page";
import { Card, CARD_TITLE_CLASS, LoadFailed, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { listMonitor } from "@/lib/api/monitor";
import {
  customerCode,
  customerHref,
  CURRENCY_MISSING,
  customerListHref,
  invoiceLine,
  isRewardOnly,
  linkHref,
  linkKindPage,
  linkLabel,
  NOUN,
  refundNote,
  rowAmount,
  rowStatus,
  rowTicket,
  shortId,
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
import { GuestAvatar, type GuestFace } from "./GuestAvatar";
import { MonitorTable } from "./MonitorTable";
import { MONITOR_COLUMNS } from "@/lib/monitor-columns";
import { voucherKind } from "@/lib/ticket-desk";
import { CardBadge, CashBadge, CreditBadge, StatusBox, VisitBadge, VoucherBadge } from "./VoucherBadge";
import type { Icon } from "@phosphor-icons/react";
import { CoinsIcon, CreditCardIcon, ReceiptIcon, TicketIcon, TrayIcon, UserCircleIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { AccountLines, Line, RowModal, SplitBarView, useOpenRow, type ModalAction } from "./RowModal";
import { attempt } from "@/lib/attempt";
import { withAccount } from "@/lib/row-account";
import { useLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";
import { word } from "@/i18n/word";

/** The row grid every Monitor list shares: face · text · amount. */
export const ROW = "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-ds-subhead sm:px-5";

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
function MonitorRowModal({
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

/** A table's guest cell: the face and the name. The row opens the guest's
 *  links in its modal (MESITA-5379), so the name is not a link. */
export function GuestCell({ row, sub }: { row: MonitorRow; sub?: string | null }) {
  const t = useT();
  return <GuestName face={row.customer ? (row.face ?? null) : null} name={row.guest ?? t("monitor.label.deletedGuest")} customer={row.customer} sub={sub} />;
}

/** A gift on a phone row (MESITA-6550): both faces and "Ana to Luis Mora";
 *  an open link reads "Not taken yet" on its grey line. */
function GiftCell({ row, sub }: { row: MonitorRow; sub?: string | null }) {
  const t = useT();
  const from = row.guest ?? t("monitor.label.deletedGuest");
  const open = !row.other && row.payload.status === "open";
  return (
    <span className="flex items-start gap-3">
      <span className="relative flex shrink-0">
        <GuestAvatar face={row.customer ? (row.face ?? null) : null} size={28} />
        {row.other ? (
          <span className="ring-card -ml-2 rounded-full ring-2">
            <GuestAvatar face={row.other_customer ? (row.other_face ?? null) : null} size={28} />
          </span>
        ) : (
          // Nobody has taken it yet: an empty dashed face keeps the row's shape.
          <span aria-hidden className="border-border bg-card -ml-2 block size-7 rounded-full border border-dashed" />
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium break-words">{row.other ? t("monitor.giftTo", { from, to: row.other }) : from}</span>
        <span className="text-muted-foreground text-ds-caption-1 break-words tabular-nums">
          {[row.customer ? customerCode(row.customer) : null, open ? t("monitor.notTakenYet") : null, sub].filter(Boolean).join(" · ")}
        </span>
      </span>
    </span>
  );
}

/** Every Monitor table's guest column (MESITA-6549): the face, the name and
 *  under it the guest's #code; a guest with no key (deleted, signed out)
 *  reads quiet with no code. On a phone row (MESITA-6550) `sub` joins the
 *  grey line, and the name and line wrap, never cut; the wide table keeps
 *  them on one line. */
export function GuestName({
  face,
  name,
  customer,
  avatar,
  sub,
}: {
  face: GuestFace;
  name: string;
  customer: string | null;
  avatar?: React.ReactNode;
  sub?: string | null;
}) {
  const line = [customer ? customerCode(customer) : null, sub].filter(Boolean).join(" · ");
  return (
    <span className="flex items-start gap-3 lg:items-center">
      {avatar ?? <GuestAvatar face={face} size={32} />}
      <span className="flex min-w-0 flex-col">
        <span className={cn("font-semibold break-words lg:max-w-[12rem] lg:truncate", !customer && "text-muted-foreground")}>{name}</span>
        {line ? <span className="text-muted-foreground text-ds-caption-1 break-words tabular-nums">{line}</span> : null}
      </span>
    </span>
  );
}

/** The whole count a table can say (MESITA-6549): what is loaded once nothing
 *  older is left, else the server's own count when it says one that is not
 *  below what is loaded; null when neither is known. */
export function knownTotal(server: number | null | undefined, shown: number, more: boolean): number | null {
  if (!more) return shown;
  return server != null && server >= shown ? server : null;
}

/** The table card's top (MESITA-6549): its title and how many rows there are. */
export function TableHead({ title, total }: { title: string; total: number | null }) {
  return (
    <div className="flex items-baseline gap-2 px-4 pt-5 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
      <h2 className={CARD_TITLE_CLASS}>{title}</h2>
      {total !== null ? <span className="text-muted-foreground text-ds-subhead tabular-nums">{total.toLocaleString("en-US")}</span> : null}
    </div>
  );
}

/** The table card's bottom (MESITA-6549): "Showing N of M" on the left and
 *  Older on the right while older rows are left; a failed Older's error sits
 *  above it. */
export function TableFoot({
  shown,
  total,
  more,
  busy,
  error,
  onOlder,
}: {
  shown: number;
  total: number | null;
  more: boolean;
  busy: boolean;
  error?: string | null;
  onOlder: () => void;
}) {
  const t = useT();
  if (shown === 0 && !error) return null;
  return (
    <>
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-5 my-3 sm:mx-6")}>
          {error}
        </p>
      ) : null}
      <div className="border-hairline flex min-h-11 items-center justify-between gap-3 border-t px-4 py-3 sm:px-6 sm:py-4">
        <p className="text-muted-foreground text-ds-footnote tabular-nums">
          {total !== null
            ? t("monitor.shown", { n: shown.toLocaleString("en-US"), m: total.toLocaleString("en-US") })
            : t("monitor.shownSome", { n: shown.toLocaleString("en-US") })}
        </p>
        {more ? (
          <button
            type="button"
            className={cn(QUIET_PILL_CLASS, "disabled:opacity-60")}
            disabled={busy}
            aria-busy={busy}
            onClick={onOlder}
          >
            {busy ? t("monitor.label.loading2") : t("monitor.label.older")}
          </button>
        ) : null}
      </div>
    </>
  );
}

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

/** "Showing Ana's visits" with a Show all button (MESITA-4683, Pato: "the
 *  show all button must be bigger and clearer, more visible"; an underlined
 *  word before). */
export function FilterBanner({ text, clearHref }: { text: string; clearHref: string }) {
  const t = useT();
  return (
    <div className="border-hairline bg-thead flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-6">
      <p className="text-ds-subhead font-medium">{text}</p>
      <Link
        href={clearHref}
        className={cn(
          "bg-action-business text-action-business-foreground inline-flex h-11 items-center gap-2 rounded-full px-5 text-ds-subhead font-semibold hover:opacity-90",
          FOCUS_RING_CLASS,
        )}
      >
        <XIcon size={16} weight="bold" aria-hidden />
        {t("monitor.label.showAll")}
      </Link>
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
    <div className="border-hairline flex flex-col items-center gap-3 border-t px-6 py-8 text-center">
      <span className="bg-muted text-muted-foreground grid size-11 place-items-center rounded-full">
        <TrayIcon size={20} aria-hidden />
      </span>
      <p className="text-muted-foreground max-w-sm text-ds-subhead">{text}</p>
    </div>
  );
}

/** The server refused or failed: the owner-only card, or what went wrong. A
 *  refusal is not an error, so it stays quiet (MESITA-5673); a failure is the
 *  shell's LoadFailed with Try again, as on every other page (MESITA-5943). */
export function MonitorError({ code, error, retryHref }: { code?: string | null; error: string; retryHref: string }) {
  const t = useT();
  const owner = code === "owner_only" || code === "forbidden";
  // MESITA-6944: a viewer sees views and visits; the rest says so quietly.
  const viewer = code === "viewer_only";
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {owner || viewer ? (
        <Card>
          <p className="font-semibold">{t(viewer ? "monitor.viewerOnlyTitle" : "monitor.ownerOnlyTitle")}</p>
          <p className="text-muted-foreground mt-1 text-ds-subhead">{t(viewer ? "monitor.viewerOnlyBody" : "monitor.ownerOnlyBody")}</p>
        </Card>
      ) : (
        <LoadFailed title={t("monitor.failedTitle")} message={monitorErrorText(t, { error, code })} retryHref={retryHref} />
      )}
    </div>
  );
}
