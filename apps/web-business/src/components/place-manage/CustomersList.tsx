"use client";

// Monitor › Customers (MESITA-4538, Pato: "it counts the people and how much
// you owe them"; a table, MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO
// BE A TABLE"). One line on top, then one row per guest who saved the place,
// visited, paid, bought or holds credit here (gifted credit too): Saved ·
// Visits · Spent · Credit · Vouchers · Last seen. A click on a guest opens
// their modal (MESITA-5379): the same figures, and buttons to their Visits,
// Vouchers, Views, Gifts and Payments, and Report guest (MESITA-7148), whose
// form takes the figures' place. Since MESITA-6549 the card is the
// Monitor pattern: title and count on top, "Showing N of M" and Older at the
// bottom; You owe is one of the page's four numbers. Below `lg` (MESITA-6550)
// MonitorTable draws each guest as one
// row of the card, as on every Monitor page: name, #code and last seen on the
// left, the credit they hold on the right, the rest as lines under it.

import type { MonitorPeriod } from "@/lib/monitor-period";
import { useState } from "react";
import { ReceiptIcon, TicketIcon, EyeIcon, GiftIcon, CreditCardIcon, FlagIcon } from "@phosphor-icons/react/dist/ssr";
import { listCustomers } from "@/lib/api/monitor";
import { customerLabel, customerListHref, money, when, type CustomerRow, type CustomersPage } from "@/lib/monitor";
import { customerColumns } from "@/lib/monitor-columns";
import { MonitorTable } from "./MonitorTable";
import {
  FilterBanner,
  knownTotal,
  MonitorEmpty,
  monitorErrorText,
  TableFoot,
  TableHead,
} from "./MonitorFrame";
import { GuestName } from "./GuestCell";
import { GuestAvatar } from "./GuestAvatar";
import { attempt } from "@/lib/attempt";
import { placeTabHref } from "@/lib/routes";
import { useCapabilities } from "@/lib/place-tab";
import { useLivePage } from "@/lib/realtime/live-page";
import { useLanguage, useT } from "@/i18n/useT";
import { ReportGuest } from "./ReportGuest";
import { Line, RowModal, useOpenRow } from "./RowModal";

/** One guest's modal: their figures, then their lists filtered to them. */
function CustomerModal({ placeId, c, timezone, onClose }: { placeId: string; c: CustomerRow; timezone: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const [reporting, setReporting] = useState(false);
  // MESITA-7700: no money figure and no link to a money list while Payments is off.
  const paymentsOn = useCapabilities().payments;
  const go = (page: "visits" | "vouchers" | "views" | "gifts" | "money") => customerListHref(placeId, page, c.customer);
  return (
    <RowModal
      face={<GuestAvatar face={c.face ?? null} size={40} />}
      title={c.guest}
      sub={`${customerLabel(c.customer)} · ${t("customers.lastSeen", { when: when(c.last_seen, timezone, language) })}`}
      big={reporting || !paymentsOn ? null : money(c.spent_cents, c.currency)}
      actions={reporting ? [] : [
        ...(paymentsOn
          ? [
              { key: "visits", href: go("visits"), label: t("common.label.visits"), icon: ReceiptIcon },
              { key: "vouchers", href: go("vouchers"), label: t("common.label.vouchers"), icon: TicketIcon },
            ]
          : []),
        { key: "views", href: go("views"), label: t("common.label.clicks"), icon: EyeIcon },
        ...(paymentsOn
          ? [
              { key: "gifts", href: go("gifts"), label: t("common.label.gifts"), icon: GiftIcon },
              { key: "money", href: go("money"), label: t("common.label.cardPayments"), icon: CreditCardIcon },
            ]
          : []),
        { key: "report", onClick: () => setReporting(true), label: t("customers.report"), icon: FlagIcon },
      ]}
      onClose={onClose}
    >
      {reporting ? (
        <ReportGuest placeId={placeId} customer={c.customer} onBack={() => setReporting(false)} />
      ) : (
        <dl className="flex flex-col">
          {customerColumns(paymentsOn).filter((col) => col.id !== "lastSeen").map((col) => (
            <Line key={col.label} label={col.id === "credit" ? t("customers.label.creditYouOwe") : col.label} value={col.text(c, timezone)} />
          ))}
        </dl>
      )}
    </RowModal>
  );
}

function customerKey(c: CustomerRow): string {
  return c.customer;
}

export function CustomersList({
  placeId,
  initial,
  customer,
  period = null,
}: {
  placeId: string;
  initial: CustomersPage;
  customer: string | null;
  /** MESITA-6754: later pages follow the page's period. */
  period?: MonitorPeriod | null;
}) {
  const t = useT();
  const columns = customerColumns(useCapabilities().payments);
  // MESITA-5806: the server's re-read on a place event lands here in place.
  const { page, setPage, fresh } = useLivePage(initial, customerKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ?id=<customer> lands on that guest's modal.
  const modal = useOpenRow(customer && initial.rows.length === 1 ? initial.rows[0].customer : null);
  const open = modal.openId ? page.rows.find((c) => c.customer === modal.openId) : undefined;

  async function older() {
    if (!page.next || busy) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listCustomers(placeId, customer, page.next, false, period));
    setBusy(false);
    if (!r.ok) return setError(monitorErrorText(t, r));
    setPage({ ...r.data, rows: [...page.rows, ...r.data.rows] });
  }

  // The server counts every customer on every read (customer filter included).
  const total = knownTotal(page.count, page.rows.length, Boolean(page.next));
  return (
    <div className="flex min-w-0 flex-col">
      <TableHead title={t("common.label.customers")} total={total} />
      {customer ? (
        <FilterBanner
          text={t("customers.showing", { guest: page.rows[0]?.guest ?? t("customers.oneGuest") })}
          clearHref={placeTabHref(placeId, "customers")}
        />
      ) : null}
      {page.rows.length === 0 ? (
        <MonitorEmpty text={customer ? t("customers.guestEmpty") : t("customers.empty")} />
      ) : (
            <MonitorTable
              rows={page.rows}
              rowKey={(c) => c.customer}
              guestLabel="Guest"
              guest={(c, sub) => <GuestName face={c.face ?? null} name={c.guest} customer={c.customer} sub={sub} />}
              columns={columns}
              timezone={page.timezone}
              onOpen={(c) => modal.open(c.customer)}
              fresh={(c) => fresh.has(c.customer)}
            />
      )}
      <TableFoot shown={page.rows.length} total={total} more={Boolean(page.next)} busy={busy} error={error} onOlder={() => void older()} />
      {open ? <CustomerModal placeId={placeId} c={open} timezone={page.timezone} onClose={modal.close} /> : null}
    </div>
  );
}
