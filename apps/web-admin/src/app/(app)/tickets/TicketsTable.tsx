"use client";

// One list of Tickets (MESITA-7412): a search over one plain table, the same
// for every list. Each list names its columns; When and Place open every row.
// Below md the rows scroll sideways under the pinned place, as every admin
// table does.

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { BankIcon, EyeIcon, GiftIcon, HeartIcon, ReceiptIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { money, formatDateTime, formatUtcDay, humanizeCode } from "@/lib/format";
import { businessPlaceHref } from "@/lib/business-url";
import { Button, EmptyState, Notice, SearchField, SectionCard, StatusChip, Table, TBody, Td, Th, THead, Tr, buttonClass } from "@/components/admin-ui";
import { listTickets } from "./actions";
import type { TicketList, TicketPage, TicketRow } from "./tickets-model";

type Column = { label: string; numeric?: boolean; cell: (r: TicketRow) => React.ReactNode };

const amount = (cents: number | undefined, r: TicketRow) => (r.currency ? money(cents, r.currency) : "—");
const GUEST: Column = { label: "Guest", cell: (r) => r.guest ?? "—" };
const status = (type: "visit" | "voucher" | "gift"): Column => ({ label: "Status", cell: (r) => <StatusChip type={type} status={r.status} /> });

const COLUMNS: Record<TicketList, readonly Column[]> = {
  views: [GUEST],
  likes: [GUEST],
  visits: [
    GUEST,
    { label: "Bill", numeric: true, cell: (r) => amount(r.amount_cents, r) },
    { label: "Tip", numeric: true, cell: (r) => amount(r.tip_cents, r) },
    status("visit"),
  ],
  vouchers: [
    GUEST,
    { label: "Voucher", cell: (r) => (r.voucher ? humanizeCode(r.voucher.replace(/^voucher_/, "")) : "—") },
    { label: "Paid", numeric: true, cell: (r) => amount(r.amount_cents, r) },
    { label: "Bonus", numeric: true, cell: (r) => amount(r.bonus_cents, r) },
    status("voucher"),
    {
      label: "Ticket",
      cell: (r) => (
        <Link href={`/sales?ticket=${r.id}#voucher-ticket`} className={buttonClass({ tone: "secondary", size: "sm" })}>
          Open
        </Link>
      ),
    },
  ],
  gifts: [
    { label: "From", cell: (r) => r.guest ?? "—" },
    { label: "To", cell: (r) => r.other ?? "—" },
    { label: "Amount", numeric: true, cell: (r) => amount(r.amount_cents, r) },
    status("gift"),
  ],
  payouts: [
    { label: "Bank", cell: (r) => r.bank ?? "—" },
    { label: "Amount", numeric: true, cell: (r) => amount(r.amount_cents, r) },
    { label: "Arrives", cell: (r) => (r.arrives ? formatUtcDay(r.arrives) : "—") },
    // A payout is no ticket: its word is Stripe's.
    { label: "Status", cell: (r) => (r.status ? humanizeCode(r.status) : "—") },
  ],
};

const EMPTY: Record<TicketList, string> = {
  views: "No place has been opened yet.",
  likes: "No place has been liked yet.",
  visits: "No bill has been paid through Mesita yet.",
  vouchers: "No voucher has been sold yet.",
  gifts: "No credit has been sent to a friend yet.",
  payouts: "Stripe has not paid any place yet.",
};

const ICON: Record<TicketList, React.ReactNode> = {
  views: <EyeIcon aria-hidden />,
  likes: <HeartIcon aria-hidden />,
  visits: <ReceiptIcon aria-hidden />,
  vouchers: <TicketIcon aria-hidden />,
  gifts: <GiftIcon aria-hidden />,
  payouts: <BankIcon aria-hidden />,
};

const haystack = (r: TicketRow) => [r.place?.name, r.guest, r.other, r.bank].filter(Boolean).join(" ").toLowerCase();

export function TicketsTable({ list, title, initial, loadError }: { list: TicketList; title: string; initial: TicketPage | null; loadError: string | null }) {
  const [page, setPage] = useState<TicketPage>(initial ?? { rows: [], next: null, incomplete: false });
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [loading, startLoading] = useTransition();
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => (needle ? page.rows.filter((r) => haystack(r).includes(needle)) : page.rows), [page.rows, needle]);

  function older() {
    startLoading(async () => {
      const r = await listTickets(list, page.next);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setError(null);
      setPage({ rows: [...page.rows, ...r.rows], next: r.next, incomplete: page.incomplete || r.incomplete });
    });
  }

  return (
    <SectionCard
      icon={ICON[list]}
      title={title}
      right={
        loadError === null && page.rows.length > 0 ? (
          <span className="type-label text-muted-foreground tabular-nums">
            {needle ? `${shown.length} of ${page.rows.length}` : `${page.rows.length}${page.next ? "+" : ""}`}
          </span>
        ) : null
      }
    >
      {loadError ? (
        <Notice tone="error" className="mt-4">
          {loadError}. Reload the page to try again.
        </Notice>
      ) : page.rows.length === 0 ? (
        <EmptyState>{EMPTY[list]}</EmptyState>
      ) : (
        <>
          {page.incomplete ? (
            <Notice tone="warning" className="mt-4">
              Stripe did not answer for one of the places, so its payouts are missing here.
            </Notice>
          ) : null}
          <div className="mt-4">
            <SearchField label="Search" value={q} onChange={setQ} placeholder="Place or guest" />
          </div>
          {shown.length === 0 ? (
            <EmptyState>Nothing loaded matches.</EmptyState>
          ) : (
            <div className="mt-4">
              <Table>
                <THead>
                  <Tr>
                    <Th sticky>Place</Th>
                    <Th>When</Th>
                    {COLUMNS[list].map((c) => (
                      <Th key={c.label} numeric={c.numeric}>
                        {c.label}
                      </Th>
                    ))}
                  </Tr>
                </THead>
                <TBody>
                  {shown.map((r) => (
                    <Tr key={r.id}>
                      <Td sticky className="min-w-36 font-medium">
                        {r.place ? (
                          <a
                            href={businessPlaceHref(r.place.id, "profile")}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="[overflow-wrap:anywhere] underline-offset-4 hover:underline"
                          >
                            {r.place.name}
                          </a>
                        ) : (
                          "—"
                        )}
                      </Td>
                      <Td className="text-muted-foreground whitespace-nowrap tabular-nums">{r.at ? formatDateTime(r.at) : "—"}</Td>
                      {COLUMNS[list].map((c) => (
                        <Td key={c.label} numeric={c.numeric} className="whitespace-nowrap">
                          {c.cell(r)}
                        </Td>
                      ))}
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
          {page.next ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button tone="secondary" onClick={older} pending={loading}>
                Load older
              </Button>
              <span className="text-muted-foreground type-meta">The search looks only at what is loaded.</span>
            </div>
          ) : null}
          {error ? (
            <Notice tone="error" className="mt-3">
              {error}.
            </Notice>
          ) : null}
        </>
      )}
    </SectionCard>
  );
}
