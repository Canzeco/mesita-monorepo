"use client";

// Approvals › All places, one place's statement (MESITA-5735): reads
// admin-place-closure-statement-get for any place, closed or not: the total
// once, each guest's balance at the place, and a CSV of the same rows.

import { useEffect, useState } from "react";
import { Button, EmptyState, Notice, Spinner, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { formatShortDate, money } from "@/lib/format";
import { type ClosureStatement, readClosureStatement, type StatementGuest } from "./actions";

/** A guest as the admin console names a consumer (Admin › Consumers,
 *  personName): first and last name, else "No name yet"; never more. A
 *  guest whose account is gone reads "Deleted account". */
export function guestName(g: Pick<StatementGuest, "consumer_id" | "first_name" | "last_name">): string {
  if (!g.consumer_id) return "Deleted account";
  return [g.first_name?.trim(), g.last_name?.trim()].filter(Boolean).join(" ") || "No name yet";
}

/** Whole cents as a plain decimal for the CSV ("1150.50", "-20.00"). */
function csvAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * One CSV cell. Text a spreadsheet would run as a formula (a leading =, +, -,
 * @, tab or carriage return, e.g. a guest's typed name) gets a leading single
 * quote; plain amounts such as "-20.00" stay numbers.
 */
export function csvCell(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The statement as CSV: the same guest rows as the screen, then the purchases
 * in flight when there are any, then the total, which is the outstanding the
 * row shows. Amounts are plain decimals of the place's currency, named in the
 * header.
 */
export function statementCsv(s: ClosureStatement): string {
  const rows: string[][] = [["Guest", `Balance (${s.currency})`, `Of which open gifts (${s.currency})`]];
  for (const g of s.guests) rows.push([guestName(g), csvAmount(g.balance_cents), csvAmount(g.open_gift_cents)]);
  if (s.in_flight_cents !== 0) rows.push(["Purchases still being paid (not owed yet)", csvAmount(s.in_flight_cents), ""]);
  rows.push(["Total outstanding", csvAmount(s.outstanding_cents), ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

function downloadCsv(s: ClosureStatement) {
  const blob = new Blob([statementCsv(s)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = (s.place_name || s.place_id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  a.download = `statement-${slug || s.place_id}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * What a place owes Mesita, guest by guest (MESITA-5735): read when it
 * opens. The total is printed once and is the row's outstanding; the guest
 * rows sum to it, less any purchase still being paid, shown apart.
 */
export function PlaceStatement({ placeId }: { placeId: string }) {
  const [state, setState] = useState<{ statement: ClosureStatement } | { error: string } | null>(null);

  useEffect(() => {
    let live = true;
    readClosureStatement(placeId).then((r) => {
      if (live) setState(r.ok ? { statement: r.statement } : { error: r.error });
    });
    return () => { live = false; };
  }, [placeId]);

  if (!state) return <Spinner label="Reading the statement" />;
  if ("error" in state) return <Notice>{`Couldn't read the statement: ${state.error}`}</Notice>;
  const s = state.statement;
  return (
    <div className="flex flex-col gap-ds-md text-ds-subhead">
      <div className="flex flex-wrap items-start justify-between gap-ds-md">
        <div>
          <div className="font-semibold">{`Statement: ${s.place_name || s.place_id}`}</div>
          <div className="text-ds-muted">
            {s.closed_at ? `Closed ${formatShortDate(s.closed_at)}. ` : "Open. "}
            Face value: what its guests hold there. Nothing is collected here.
          </div>
        </div>
        <Button tone="secondary" size="sm" onClick={() => downloadCsv(s)}>Download CSV</Button>
      </div>
      {s.guests.length === 0 ? (
        <EmptyState>No guest holds credit here.</EmptyState>
      ) : (
        <Table>
          <THead>
            <Tr>
              <Th>Guest</Th>
              <Th numeric>Balance</Th>
            </Tr>
          </THead>
          <TBody>
            {s.guests.map((g, i) => (
              <Tr key={g.consumer_id ?? `gone-${i}`}>
                <Td>{guestName(g)}</Td>
                <Td numeric>
                  <div>{money(g.balance_cents, s.currency)}</div>
                  {g.open_gift_cents ? <div className="text-ds-muted text-ds-caption-1">{`${money(g.open_gift_cents, s.currency)} in open gifts`}</div> : null}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {s.in_flight_cents !== 0 ? (
        <div className="text-ds-muted flex justify-between gap-ds-md">
          <span>Purchases still being paid (not owed yet)</span>
          <span className="tabular-nums">{money(s.in_flight_cents, s.currency)}</span>
        </div>
      ) : null}
      <div className="border-ds-separator flex justify-between gap-ds-md border-t pt-ds-sm font-semibold">
        <span>Total outstanding</span>
        <span className="tabular-nums">{money(s.outstanding_cents, s.currency)}</span>
      </div>
    </div>
  );
}
