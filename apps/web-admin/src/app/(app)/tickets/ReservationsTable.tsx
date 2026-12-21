"use client";

// Tickets › Reservations: the same plain table as every other list of Tickets
// (TicketsTable), one row a ticket, newest first, no search and no filter
// (Pato, 2026-12-18, MESITA-7448). Open shows one ticket's reference, notes
// and calls under its row. When is the moment it was asked, as on the other
// lists; Booked for is the place's wall clock, and says UTC when the place's
// zone is unknown (callLogZone, MESITA-6008). The status is the ticket
// catalog's (`ticket_status`, MESITA-5546). Nothing here changes a ticket.

import { Fragment, useState, useTransition } from "react";
import { CalendarCheckIcon } from "@phosphor-icons/react/dist/ssr";
import { Button, Chip, EmptyState, Notice, SectionCard, StatusChip, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { businessPlaceHref } from "@/lib/business-url";
import { formatDateTime } from "@/lib/format";
import { CallLog, callLogZone } from "./CallLog";
import { listReservations, type AdminReservation } from "./reservations-actions";

const COLUMN_COUNT = 7;

/** The booked time on the place's clock, written as When is. */
function bookedFor(r: AdminReservation): string {
  const zone = callLogZone(r.place?.timezone);
  const at = new Date(r.reserved_at);
  if (Number.isNaN(at.getTime())) return r.reserved_at;
  const text = at.toLocaleString("en-US", { timeZone: zone.timeZone, dateStyle: "medium", timeStyle: "short" });
  return zone.label === "UTC" ? `${text} UTC` : text;
}

function guestName(r: AdminReservation): string {
  const typed = [r.guest_first_name, r.guest_last_name].map((s) => s?.trim()).filter(Boolean).join(" ");
  return typed || r.consumer_first_name || "—";
}

/** What Open shows above the calls. */
function facts(r: AdminReservation): string {
  return [
    r.reference_code ? `Ref ${r.reference_code}` : null,
    r.member_number ? `Member ${r.member_number}` : "No member",
    r.notes,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ReservationsTable({ reservations: first, capped: firstCapped, loadError }: { reservations: AdminReservation[]; capped: boolean; loadError: string | null }) {
  const [rows, setRows] = useState(first);
  const [capped, setCapped] = useState(firstCapped);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  function older() {
    const last = rows[rows.length - 1];
    if (!last) return;
    startLoading(async () => {
      const r = await listReservations({ created_at: last.created_at, id: last.id });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setError(null);
      const seen = new Set(rows.map((x) => x.id));
      setRows([...rows, ...r.reservations.filter((x) => !seen.has(x.id))]);
      setCapped(r.capped);
    });
  }

  return (
    <SectionCard
      icon={<CalendarCheckIcon aria-hidden />}
      title="Reservations"
      right={
        loadError === null && rows.length > 0 ? (
          <span className="text-ds-caption-2 text-ds-muted tabular-nums">{`${rows.length}${capped ? "+" : ""}`}</span>
        ) : null
      }
    >
      {loadError ? (
        <Notice tone="error" className="mt-ds-lg">
          Couldn&apos;t load reservations: {loadError}. Reload the page to try again.
        </Notice>
      ) : rows.length === 0 ? (
        <EmptyState>No reservations yet.</EmptyState>
      ) : (
        <div className="mt-ds-lg">
          <Table>
            <THead>
              <Tr>
                <Th sticky>Place</Th>
                <Th>When</Th>
                <Th>Guest</Th>
                <Th>Booked for</Th>
                <Th numeric>Party</Th>
                <Th>Status</Th>
                <Th>Ticket</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((r) => {
                const open = openId === r.id;
                return (
                  <Fragment key={r.id}>
                    <Tr>
                      <Td sticky className="min-w-36 font-semibold">
                        {r.place ? (
                          <a
                            href={businessPlaceHref(r.place.id, "profile")}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="[overflow-wrap:anywhere] underline-offset-4 hover:underline"
                          >
                            {r.place.name ?? "Unnamed place"}
                          </a>
                        ) : (
                          "—"
                        )}
                      </Td>
                      <Td className="text-ds-muted whitespace-nowrap tabular-nums">{formatDateTime(r.created_at)}</Td>
                      <Td className="whitespace-nowrap">{guestName(r)}</Td>
                      <Td className="whitespace-nowrap tabular-nums">{bookedFor(r)}</Td>
                      <Td numeric>{r.party_size}</Td>
                      <Td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-ds-sm">
                          <StatusChip type="reservation" status={r.ticket_status} dot={r.ticket_status === "calling"} />
                          {r.is_test ? <Chip>Test</Chip> : null}
                        </span>
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Button tone="secondary" size="sm" aria-expanded={open} onClick={() => setOpenId(open ? null : r.id)}>
                          {open ? "Close" : "Open"}
                        </Button>
                      </Td>
                    </Tr>
                    {open ? (
                      <Tr>
                        <Td colSpan={COLUMN_COUNT} className="bg-ds-fill">
                          <p className="text-ds-subhead [overflow-wrap:anywhere]">{facts(r)}</p>
                          <CallLog legs={r.calls ?? []} timeZone={r.place?.timezone} />
                        </Td>
                      </Tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}
      {capped ? (
        <div className="mt-ds-lg">
          <Button tone="secondary" onClick={older} pending={loading}>
            Load older
          </Button>
        </div>
      ) : null}
      {error ? (
        <Notice tone="error" className="mt-ds-md">
          Couldn&apos;t load older reservations: {error}.
        </Notice>
      ) : null}
    </SectionCard>
  );
}
