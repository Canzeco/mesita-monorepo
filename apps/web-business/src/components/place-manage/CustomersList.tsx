"use client";

// Monitor › Customers (MESITA-4538, Pato: "it counts the people and how much
// you owe them"; a table since MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO
// BE A TABLE"). One line on top, then one row per guest who saved the place,
// visited, paid, bought or holds credit here (gifted credit too): Saved ·
// Visits · Spent · Credit · Vouchers · Last seen. A click on a guest opens
// their modal (MESITA-5379): the same figures, and buttons to their Visits,
// Vouchers, Views, Gifts and Payments.

import { useState } from "react";
import { ReceiptIcon, TicketIcon, EyeIcon, GiftIcon, CreditCardIcon } from "@phosphor-icons/react/dist/ssr";
import { listCustomers } from "@/lib/business-api";
import { customerLabel, customerListHref, EMPTY, money, when, type CustomerRow, type CustomersPage } from "@/lib/monitor";
import { CUSTOMER_COLUMNS } from "@/lib/monitor-columns";
import { MonitorTable } from "./MonitorTable";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { FilterBanner } from "./MonitorList";
import { GuestAvatar } from "./GuestAvatar";
import { attempt } from "@/lib/attempt";
import { useLivePage } from "@/lib/realtime/live-page";
import { Line, RowModal, useOpenRow } from "./RowModal";

/** One guest's modal: their figures, then their lists filtered to them. */
function CustomerModal({ placeId, c, timezone, onClose }: { placeId: string; c: CustomerRow; timezone: string; onClose: () => void }) {
  const go = (page: "visits" | "vouchers" | "views" | "gifts" | "money") => customerListHref(placeId, page, c.customer);
  return (
    <RowModal
      face={<GuestAvatar face={c.face ?? null} size={40} />}
      title={c.guest}
      sub={`${customerLabel(c.customer)} · last seen ${when(c.last_seen, timezone)}`}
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

export function CustomersList({ placeId, initial, customer }: { placeId: string; initial: CustomersPage; customer: string | null }) {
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
    if (!r.ok) return setError(r.error);
    setPage({ ...r.data, rows: [...page.rows, ...r.data.rows] });
  }

  return (
    <div className="flex min-w-0 flex-col">
      {customer ? (
        <FilterBanner text={`Showing ${page.rows[0]?.guest ?? "one guest"}`} clearHref={`/places/${encodeURIComponent(placeId)}/customers`} />
      ) : (
        <p className="border-border border-b px-5 py-3 text-sm font-semibold sm:px-6">
          {page.count.toLocaleString("en-US")} {page.count === 1 ? "customer" : "customers"} · You owe {money(page.owed_cents, page.currency)}
        </p>
      )}
      {page.rows.length === 0 ? (
        <p className="text-muted-foreground px-5 py-4 text-sm sm:px-6">
          {customer ? "This guest has not saved, visited or bought anything here yet." : EMPTY.customers}
        </p>
      ) : (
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
      {open ? <CustomerModal placeId={placeId} c={open} timezone={page.timezone} onClose={modal.close} /> : null}
    </div>
  );
}
