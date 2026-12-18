"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { CalendarCheckIcon } from "@phosphor-icons/react/dist/ssr";
import {
  Button,
  Chip,
  ChoicePill,
  EmptyState,
  Notice,
  SearchField,
  SectionCard,
  StatusChip,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import { businessPlaceHref } from "@/lib/business-url";
import { formatCountOf, humanizeCode } from "@/lib/format";
import { listReservations, type AdminReservation } from "./reservations-actions";
import { CallLog, callLogZone } from "./CallLog";
import { RESERVATIONS_TAB } from "./nav";

// Tickets › Reservations (MESITA-3960): one read-only table of every
// reservation ticket, newest first, 500 loaded at a time, with a search and
// a status filter over what is loaded (MESITA-7325). When and Asked are the place's wall clock
// (every slot is booked in the place's own zone, docs/reservations/place-side.md);
// a row with no place, or a zone the runtime does not know, reads UTC and says
// so, never the server's zone (callLogZone, MESITA-6008). A place
// opens in the Business app (MESITA-3104); nothing here changes a ticket.
// The status is the ticket's one status from the ticket status catalog
// (`ticket_status`, MESITA-5546): its word and its colour are the catalog's,
// so a call on the line reads Calling (blue, with the live dot) and a waiting
// ticket Pending (amber).
// Under each ticket, its calls: one row per call on every leg (MESITA-5562).
// Design pass (MESITA-5684): below md each ticket is one stacked row (status,
// then when, place, guest, then ref and asked, then its calls), so nothing
// scrolls sideways at 375 px; from md the seven-column table.

/** The time in the place's zone; a UTC fallback always says UTC, and `sayZone`
 *  names the place's zone too where no column header does. */
function placeTime(iso: string, timeZone: string | undefined, sayZone = false): string {
  const zone = callLogZone(timeZone);
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone.timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  if (zone.label === "UTC") return `${text} UTC`;
  return sayZone ? `${text} place time` : text;
}

function guestName(r: AdminReservation): string {
  const typed = [r.guest_first_name, r.guest_last_name].map((s) => s?.trim()).filter(Boolean).join(" ");
  return typed || r.consumer_first_name || "—";
}

/** The member line under the guest's name, with the ticket's notes. */
function guestMeta(r: AdminReservation): string {
  return `${r.member_number ? `Member ${r.member_number}` : "No member"}${r.notes ? ` · ${r.notes}` : ""}`;
}

function hasCalls(r: AdminReservation): boolean {
  return (r.calls ?? []).some((l) => l.entries.length > 0 || l.note);
}

/** The place, opening in the Business app; the name breaks rather than widen the row. */
function PlaceName({ r }: { r: AdminReservation }) {
  if (r.place) {
    return (
      <a
        href={businessPlaceHref(r.place.id, "profile")}
        target="_blank"
        rel="noopener noreferrer"
        className="text-foreground font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline"
      >
        {r.place.name ?? "Unnamed place"}
      </a>
    );
  }
  return <span className="[overflow-wrap:anywhere]">—</span>;
}

/** The catalog status, with Test beside it on a test ticket. */
function Status({ r }: { r: AdminReservation }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusChip type="reservation" status={r.ticket_status} dot={r.ticket_status === "calling"} />
      {r.is_test ? <Chip>Test</Chip> : null}
    </span>
  );
}

/** Below md: one stacked row per ticket, its calls under it. */
function ReservationList({ reservations }: { reservations: AdminReservation[] }) {
  return (
    <ul className="divide-border border-border mt-4 divide-y border-t md:hidden" data-admin-reservations-list>
      {reservations.map((r) => (
        <li key={r.id} className="flex flex-col gap-1.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <Status r={r} />
            <span className="type-label text-muted-foreground tabular-nums">Party of {r.party_size}</span>
          </div>
          <p className="text-foreground text-sm font-semibold tabular-nums">
            {placeTime(r.reserved_at, r.place?.timezone, true)}
          </p>
          <p className="text-sm">
            <PlaceName r={r} />
          </p>
          <div className="text-sm">
            <p className="text-foreground [overflow-wrap:anywhere]">{guestName(r)}</p>
            <p className="text-muted-foreground type-meta [overflow-wrap:anywhere]">{guestMeta(r)}</p>
          </div>
          <p className="text-muted-foreground type-meta">
            {r.reference_code ? (
              <>
                Ref <span className="font-mono">{r.reference_code}</span> ·{" "}
              </>
            ) : null}
            <span className="whitespace-nowrap">Asked {placeTime(r.created_at, r.place?.timezone, true)}</span>
          </p>
          {hasCalls(r) ? <CallLog legs={r.calls ?? []} timeZone={r.place?.timezone} /> : null}
        </li>
      ))}
    </ul>
  );
}

/** From md: the table, each ticket's calls in a tinted row under it. */
function ReservationTable({ reservations }: { reservations: AdminReservation[] }) {
  return (
    <div className="hidden md:block">
      <Table className="mt-4" data-admin-reservations>
        <THead>
          <Tr>
            <Th>When (place time)</Th>
            <Th>Place</Th>
            <Th>Under the name</Th>
            <Th numeric>Party</Th>
            <Th>Status</Th>
            <Th>Ref</Th>
            <Th>Asked (place time)</Th>
          </Tr>
        </THead>
        <TBody>
          {reservations.map((r) => (
            <Fragment key={r.id}>
              <Tr className={hasCalls(r) ? "border-b-0" : undefined}>
                <Td className="align-top font-medium whitespace-nowrap tabular-nums">
                  {placeTime(r.reserved_at, r.place?.timezone)}
                </Td>
                <Td className="min-w-40 align-top">
                  <PlaceName r={r} />
                </Td>
                <Td className="min-w-40 align-top">
                  <div className="[overflow-wrap:anywhere]">{guestName(r)}</div>
                  <div className="text-muted-foreground type-meta [overflow-wrap:anywhere]">{guestMeta(r)}</div>
                </Td>
                <Td numeric className="align-top">
                  {r.party_size}
                </Td>
                <Td className="align-top">
                  <Status r={r} />
                </Td>
                <Td className="type-meta align-top font-mono whitespace-nowrap">{r.reference_code ?? "—"}</Td>
                <Td className="text-muted-foreground type-meta align-top whitespace-nowrap tabular-nums">
                  {placeTime(r.created_at, r.place?.timezone)}
                </Td>
              </Tr>
              {hasCalls(r) ? (
                <Tr>
                  <Td colSpan={7} className="bg-muted/40 pt-0">
                    <CallLog legs={r.calls ?? []} timeZone={r.place?.timezone} />
                  </Td>
                </Tr>
              ) : null}
            </Fragment>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

/** The words a search matches: the place, the names, the member, the ref. */
const haystack = (r: AdminReservation) =>
  [r.place?.name, r.guest_first_name, r.guest_last_name, r.consumer_first_name, r.member_number, r.reference_code]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

export function ReservationsTable({
  reservations: first,
  capped: firstCapped,
  loadError,
  guest,
}: {
  reservations: AdminReservation[];
  capped: boolean;
  loadError: string | null;
  /** The one guest whose tickets these are; null for everyone's. */
  guest: string | null;
}) {
  // Paging (MESITA-7325): each "Load older" reads the next 500 after the last
  // row shown and appends them, so every ticket is reachable.
  const [reservations, setReservations] = useState(first);
  const [capped, setCapped] = useState(firstCapped);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [status, setStatus] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of reservations) {
      const k = r.ticket_status ?? "unknown";
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [reservations]);
  const needle = q.trim().replace(/^#/, "").toLowerCase();
  const shown = useMemo(
    () =>
      reservations.filter(
        (r) => (status === null || (r.ticket_status ?? "unknown") === status) && (!needle || haystack(r).includes(needle)),
      ),
    [reservations, status, needle],
  );

  function loadOlder() {
    const last = reservations[reservations.length - 1];
    if (!last) return;
    startLoading(async () => {
      const r = await listReservations(guest, { created_at: last.created_at, id: last.id });
      if (!r.ok) {
        setOlderError(r.error);
        return;
      }
      setOlderError(null);
      const seen = new Set(reservations.map((x) => x.id));
      setReservations([...reservations, ...r.reservations.filter((x) => !seen.has(x.id))]);
      setCapped(r.capped);
    });
  }

  return (
    <SectionCard
      icon={<CalendarCheckIcon aria-hidden />}
      title={guest ? "This guest's reservations" : "All reservations"}
      right={
        loadError === null && reservations.length > 0 ? (
          <span className="type-label text-muted-foreground tabular-nums">
            {shown.length === reservations.length
              ? formatCountOf(reservations.length, "ticket", "tickets")
              : `${shown.length} of ${formatCountOf(reservations.length, "ticket", "tickets")}`}
          </span>
        ) : null
      }
    >
      {guest ? (
        <p className="mt-3 text-sm">
          <a href={RESERVATIONS_TAB} className="underline underline-offset-4">
            Show every guest
          </a>
        </p>
      ) : null}
      {loadError ? (
        <Notice tone="error" className="mt-4">
          Couldn&apos;t load reservations: {loadError}. Reload the page to try again.
        </Notice>
      ) : reservations.length === 0 ? (
        <EmptyState>{guest ? "This guest has no reservations." : "No reservations yet."}</EmptyState>
      ) : (
        <>
          <div className="mt-4 flex flex-col gap-3">
            <SearchField label="Search" value={q} onChange={setQ} placeholder="Place, name, member number or reference" />
            <div role="group" aria-label="Filter by status" className="flex flex-wrap items-center gap-2">
              <ChoicePill active={status === null} onClick={() => setStatus(null)}>
                All {reservations.length}
              </ChoicePill>
              {counts.map(([k, n]) => (
                <ChoicePill key={k} active={status === k} onClick={() => setStatus(k)}>
                  {humanizeCode(k)} {n}
                </ChoicePill>
              ))}
            </div>
          </div>
          {shown.length === 0 ? (
            <EmptyState>No loaded ticket matches.</EmptyState>
          ) : (
            <>
              <ReservationList reservations={shown} />
              <ReservationTable reservations={shown} />
            </>
          )}
        </>
      )}
      {/* The server answers 500 a page; older ones load on demand (MESITA-7325). */}
      {capped ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button tone="secondary" onClick={loadOlder} pending={loading}>
            Load 500 older
          </Button>
          <span className="text-muted-foreground type-meta">
            The newest {reservations.length} are loaded; the filters above search only these.
          </span>
        </div>
      ) : null}
      {olderError ? (
        <Notice tone="error" className="mt-3">
          Couldn&apos;t load older reservations: {olderError}.
        </Notice>
      ) : null}
    </SectionCard>
  );
}
