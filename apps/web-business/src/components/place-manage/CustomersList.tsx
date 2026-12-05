"use client";

// Monitor › Customers (MESITA-4538, Pato: "it counts the people and how much
// you owe them"; a table since MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO
// BE A TABLE"). One line on top, then one row per guest who saved the place,
// visited, paid, bought or holds credit here (gifted credit too): Saved ·
// Visits · Spent · Credit · Vouchers · Last seen. A click on a guest opens
// their modal (MESITA-5379): the same figures, and buttons to their Visits,
// Vouchers, Views, Gifts and Payments. Below `md` (MESITA-5776) each guest is
// one stacked row instead, so nothing scrolls sideways on a phone; the
// sentences read in the console's language, the column words stay English.

import { useState } from "react";
import { ReceiptIcon, TicketIcon, EyeIcon, GiftIcon, CreditCardIcon } from "@phosphor-icons/react/dist/ssr";
import { listCustomers } from "@/lib/business-api";
import { customerLabel, customerListHref, money, when, type CustomerRow, type CustomersPage } from "@/lib/monitor";
import { CUSTOMER_COLUMNS } from "@/lib/monitor-columns";
import { MonitorTable } from "./MonitorTable";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { FilterBanner, MonitorEmpty, monitorErrorText } from "./MonitorList";
import { GuestAvatar } from "./GuestAvatar";
import { attempt } from "@/lib/attempt";
import { useLivePage } from "@/lib/realtime/live-page";
import { FRESH_ROW } from "@/lib/realtime/live-merge";
import { useLanguage, useT } from "@/i18n/useT";
import { Line, OPENS, RowModal, useOpenRow } from "./RowModal";

/** One guest's modal: their figures, then their lists filtered to them. */
function CustomerModal({ placeId, c, timezone, onClose }: { placeId: string; c: CustomerRow; timezone: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const go = (page: "visits" | "vouchers" | "views" | "gifts" | "money") => customerListHref(placeId, page, c.customer);
  return (
    <RowModal
      face={<GuestAvatar face={c.face ?? null} size={40} />}
      title={c.guest}
      sub={`${customerLabel(c.customer)} · ${t("customers.lastSeen", { when: when(c.last_seen, timezone, language) })}`}
      big={money(c.spent_cents, c.currency)}
      actions={[
        { key: "visits", href: go("visits"), label: "Visits", icon: ReceiptIcon },
        { key: "vouchers", href: go("vouchers"), label: "Vouchers", icon: TicketIcon },
        { key: "views", href: go("views"), label: "Views", icon: EyeIcon },
        { key: "gifts", href: go("gifts"), label: "Gifts", icon: GiftIcon },
        { key: "money", href: go("money"), label: "Payments", icon: CreditCardIcon },
      ]}
      onClose={onClose}
    >
      <dl className="flex flex-col">
        {CUSTOMER_COLUMNS.filter((col) => col.label !== "Last seen").map((col) => (
          <Line key={col.label} label={col.label === "Credit" ? "Credit (you owe)" : col.label} value={col.text(c, timezone)} />
        ))}
      </dl>
    </RowModal>
  );
}

function customerKey(c: CustomerRow): string {
  return c.customer;
}

/** One guest below `md` (MESITA-5776): face · who and when · the credit they
 *  hold, then what they did on one wrapping line, so nothing scrolls sideways
 *  at 375 px. The labels are the table's column words; the whole row opens
 *  the guest's modal, as a table row does. */
function CustomerItem({ c, timezone, onOpen, fresh }: { c: CustomerRow; timezone: string; onOpen: () => void; fresh: boolean }) {
  const { language } = useLanguage();
  const did = [c.saved ? "Saved" : null, `Visits ${c.visits}`, `Vouchers ${c.vouchers}`, `Spent ${money(c.spent_cents, c.currency)}`].filter(Boolean);
  return (
    <li className={cn(fresh && FRESH_ROW)}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "grid min-h-11 w-full grid-cols-[32px_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3 text-left text-sm",
          OPENS,
          FOCUS_RING_CLASS,
        )}
      >
        <GuestAvatar face={c.face ?? null} size={32} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{c.guest}</span>
          <span className="text-muted-foreground text-xs">
            {customerLabel(c.customer)} · <span className="whitespace-nowrap">{when(c.last_seen, timezone, language)}</span>
          </span>
        </span>
        <span className="text-right">
          <span className="text-muted-foreground block text-xs">Credit</span>
          <span className="block font-semibold whitespace-nowrap tabular-nums">{money(c.owed_cents, c.currency)}</span>
        </span>
        <span className="text-muted-foreground col-start-2 col-end-4 text-xs tabular-nums">
          {did.map((d, i) => (
            <span key={d} className="whitespace-nowrap">
              {i > 0 ? " · " : null}
              {d}
            </span>
          ))}
        </span>
      </button>
    </li>
  );
}

export function CustomersList({ placeId, initial, customer }: { placeId: string; initial: CustomersPage; customer: string | null }) {
  const t = useT();
  const { language } = useLanguage();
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
    const r = await attempt(listCustomers(placeId, customer, page.next));
    setBusy(false);
    if (!r.ok) return setError(monitorErrorText(t, r));
    setPage({ ...r.data, rows: [...page.rows, ...r.data.rows] });
  }

  return (
    <div className="flex min-w-0 flex-col">
      {customer ? (
        <FilterBanner
          text={t("customers.showing", { guest: page.rows[0]?.guest ?? t("customers.oneGuest") })}
          clearHref={`/places/${encodeURIComponent(placeId)}/customers`}
        />
      ) : (
        <p className="border-border flex flex-wrap items-baseline gap-x-2 border-b px-5 py-3 text-sm sm:px-6">
          <span className="font-semibold">{t("customers.count", { count: page.count, n: page.count.toLocaleString(language) })}</span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span className="font-semibold tabular-nums">{t("customers.owe", { amount: money(page.owed_cents, page.currency) })}</span>
        </p>
      )}
      {page.rows.length === 0 ? (
        <MonitorEmpty text={customer ? t("customers.guestEmpty") : t("customers.empty")} />
      ) : (
        <>
          <ul className="divide-border divide-y md:hidden">
            {page.rows.map((c) => (
              <CustomerItem key={c.customer} c={c} timezone={page.timezone} onOpen={() => modal.open(c.customer)} fresh={fresh.has(c.customer)} />
            ))}
          </ul>
          <div className="hidden md:block">
            <MonitorTable
              placeId={placeId}
              rows={page.rows}
              rowKey={(c) => c.customer}
              guestLabel="Guest"
              guest={(c) => (
                <span className="flex items-center gap-2.5">
                  <GuestAvatar face={c.face ?? null} size={28} />
                  <span className="flex min-w-0 flex-col">
                    <span className="max-w-[12rem] truncate font-medium">{c.guest}</span>
                    <span className="text-muted-foreground text-xs">{customerLabel(c.customer)}</span>
                  </span>
                </span>
              )}
              columns={CUSTOMER_COLUMNS}
              timezone={page.timezone}
              onOpen={(c) => modal.open(c.customer)}
              fresh={(c) => fresh.has(c.customer)}
            />
          </div>
        </>
      )}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-5 my-3 sm:mx-6")}>
          {error}
        </p>
      ) : null}
      {page.next ? (
        <button
          type="button"
          className={cn(
            "text-muted-foreground hover:text-foreground hover:bg-muted/40 border-border min-h-11 border-t px-5 py-3 text-left text-sm font-semibold sm:px-6",
            FOCUS_RING_CLASS,
          )}
          disabled={busy}
          onClick={() => void older()}
        >
          {busy ? "Loading…" : "Older"}
        </button>
      ) : null}
      {open ? <CustomerModal placeId={placeId} c={open} timezone={page.timezone} onClose={modal.close} /> : null}
    </div>
  );
}
