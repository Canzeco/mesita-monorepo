"use client";

// People › Consumers (MESITA-5386). One card: every guest (email, phone,
// how they sign in, the month's reservations, places managed; closed
// accounts carry a Closed chip, MESITA-7323), searchable here because the list is whole.
// Design pass (MESITA-5689): below md each guest is one stacked row with its
// contact lines under the name, so nothing scrolls sideways at 375 px; from
// md the table puts the three contact fields in one column so it fits the pane.

import { useMemo, useState } from "react";
import { UsersIcon } from "@phosphor-icons/react";
import {
  Chip,
  EmptyState,
  Notice,
  SearchField,
  SectionCard,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { formatCount, formatCountOf, formatShortDate } from "@/lib/format";
import type { Consumer } from "./actions";

const date = (iso: string | null) => (iso ? formatShortDate(iso) : "—");

/** Lower-cased haystack a search matches against. */
const haystack = (c: Consumer) =>
  [c.name, c.code, c.code?.replace("-", ""), c.email, c.phone, c.instagram, c.closedAt ? "closed" : null].filter(Boolean).join(" ").toLowerCase();

/** The contact lines a guest has, in a fixed order; empty ones left out. */
function contacts(c: Consumer): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (c.email) rows.push({ label: "Email", value: c.email });
  if (c.phone) rows.push({ label: "Phone", value: c.phone });
  if (c.instagram) rows.push({ label: "Instagram", value: `@${c.instagram}` });
  return rows;
}

const SIGN_IN: Record<string, string> = { apple: "Apple", google: "Google", phone: "Phone", email: "Email" };
/** "Apple · Phone", or a dash for an account Auth no longer holds. */
const signInLabel = (c: Consumer) => (c.signIn ?? []).map((m) => SIGN_IN[m] ?? m).join(" · ") || "—";
/** "3 of 10" this month; "3" when the limit is switched off. */
const reservationsLabel = (c: Consumer) =>
  c.reservationCap == null ? formatCount(c.reservationsUsed ?? 0) : `${formatCount(c.reservationsUsed ?? 0)} of ${formatCount(c.reservationCap)}`;

/** The guest's tickets on Places › Reservations (MESITA-7325). */
function ReservationsLink({ c }: { c: Consumer }) {
  return (
    <a href={`/manage-reservations?guest=${c.id}`} className="underline underline-offset-4" aria-label={`Reservations of ${c.name}`}>
      {reservationsLabel(c)}
    </a>
  );
}

const managesLabel = (n: number) => `Manages ${formatCountOf(n, "place", "places")}`;

/** Name, then the Test chip; the name breaks rather than widen the row. */
function GuestName({ c }: { c: Consumer }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-foreground min-w-0 font-semibold break-words">{c.name}</span>
      {c.isTest ? <Chip tone="neutral">Test</Chip> : null}
      {c.closedAt ? <Chip tone="warning">{`Closed ${date(c.closedAt)}`}</Chip> : null}
    </div>
  );
}

/** Below md: one stacked row per guest, the row detail in full. */
function GuestList({ rows }: { rows: Consumer[] }) {
  return (
    <ul className="divide-border border-border divide-y border-t md:hidden" data-admin-consumers-list>
      {rows.map((c) => {
        const lines = contacts(c);
        return (
          <li key={c.id} className="flex flex-col gap-1.5 py-3">
            <GuestName c={c} />
            <p className="type-label text-muted-foreground">
              {[c.code ? `#${c.code}` : null, `Joined ${date(c.createdAt)}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {lines.length > 0 ? (
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                {lines.map((l) => (
                  <div key={l.label} className="contents">
                    <dt className="text-muted-foreground">{l.label}</dt>
                    <dd className="text-foreground min-w-0 [overflow-wrap:anywhere]">{l.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-muted-foreground text-sm">No email, phone or Instagram.</p>
            )}
            <p className="text-muted-foreground text-sm">
              {`Signs in with ${signInLabel(c)} · Reservations this month `}
              <ReservationsLink c={c} />
            </p>
            {c.managesPlaces > 0 ? <p className="text-foreground text-sm">{managesLabel(c.managesPlaces)}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** From md: the table, contact fields stacked in one column. */
function GuestTable({ rows }: { rows: Consumer[] }) {
  return (
    <div className="hidden md:block">
      <Table className="min-w-[820px]" data-admin-consumers>
        <THead>
          <Tr>
            <Th>Consumer</Th>
            <Th>Contact</Th>
            <Th>Signs in with</Th>
            <Th numeric>Reservations this month</Th>
            <Th numeric>Manages</Th>
            <Th>Joined</Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((c) => {
            const lines = contacts(c);
            return (
              <Tr key={c.id}>
                <Td className="align-top">
                  <GuestName c={c} />
                  {c.code ? <p className="type-label text-muted-foreground mt-0.5">#{c.code}</p> : null}
                </Td>
                <Td className="align-top">
                  {lines.length > 0 ? (
                    <ul className="flex flex-col gap-0.5">
                      {lines.map((l) => (
                        <li key={l.label} className="[overflow-wrap:anywhere]">
                          <span className="sr-only">{l.label}: </span>
                          {l.value}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </Td>
                <Td className="align-top">{signInLabel(c)}</Td>
                <Td numeric className="align-top">
                  <ReservationsLink c={c} />
                </Td>
                <Td numeric className="align-top">
                  {c.managesPlaces > 0 ? formatCount(c.managesPlaces) : "—"}
                </Td>
                <Td className="text-muted-foreground align-top whitespace-nowrap">{date(c.createdAt)}</Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}

export function ConsumersClient({
  initialConsumers,
  loadError,
}: {
  initialConsumers: Consumer[] | null;
  loadError: string | null;
}) {
  const consumers = initialConsumers;
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    // Trim first: " @ana" strips its @ only once the space is gone.
    const needle = q.trim().replace(/^[@#]/, "").trim().toLowerCase();
    if (!consumers || !needle) return consumers;
    return consumers.filter((c) => haystack(c).includes(needle));
  }, [consumers, q]);

  if (loadError) {
    return <Notice tone="error">Couldn&apos;t load consumers: {loadError}. Reload the page to try again.</Notice>;
  }

  const filtered = q.trim() !== "" && shown !== null && consumers !== null && shown.length !== consumers.length;

  return (
    <SectionCard
      icon={<UsersIcon aria-hidden />}
      title="Consumers"
      subtitle={
        consumers
          ? `${formatCountOf(consumers.length, "guest", "guests")}, ${formatCount(consumers.filter((c) => c.closedAt).length)} closed.`
          : undefined
      }
    >
      <div className="mt-4 flex flex-col gap-4">
        <SearchField
          label="Search"
          value={q}
          onChange={setQ}
          placeholder="Name, member number, email, phone or Instagram"
        />
        {shown === null || shown.length === 0 ? (
          <EmptyState>{q.trim() ? "No consumer matches that search." : "No consumers yet."}</EmptyState>
        ) : (
          <>
            {filtered ? (
              <p className="type-label text-muted-foreground" aria-live="polite">
                {formatCount(shown.length)} of {formatCount(consumers?.length ?? 0)} shown
              </p>
            ) : null}
            <GuestList rows={shown} />
            <GuestTable rows={shown} />
          </>
        )}
      </div>
    </SectionCard>
  );
}
