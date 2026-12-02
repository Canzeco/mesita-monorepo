"use client";

// Offers › Offers Setup › the lines (MESITA-5432): one closed row under the
// three steps; open, a table of the live lines (oldest first) and their
// history. A row's Line cell opens its rate, terms and disclosed fee range.
// A pending request shows only on the Credit line row.

import { Fragment, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { bpsPct, money, shortDay, type CreditLineView } from "@/lib/credit-lines";

function lineLabel(l: CreditLineView): string {
  if (l.kind === "legacy") return `Carried over · ${money(l.local_cents, l.currency)}`;
  if (l.kind === "manual") return `Granted by Mesita · ${money(l.local_cents, l.currency)}`;
  return `${l.usd_cents !== null ? `${money(l.usd_cents, "USD")} = ` : ""}${money(l.local_cents, l.currency)}`;
}

function statusOf(l: CreditLineView): string {
  if (l.state === "ended") return `Ended ${day(l.ended_at)}`;
  if (l.state === "rejected") return `Not approved ${day(l.decided_at)}`;
  return `Withdrawn ${day(l.decided_at)}`;
}

export function CreditLinesTable({ lines }: { lines: CreditLineView[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const history = lines.filter((l) => l.state === "rejected" || l.state === "withdrawn" || l.state === "ended").reverse();
  if (live.length === 0 && history.length === 0) return null;
  const summary = live.length === 0
    ? "History"
    : `${live.length} credit ${live.length === 1 ? "line" : "lines"}${history.length ? " · History" : ""}`;

  const row = (l: CreditLineView, inHistory: boolean) => {
    const expanded = open === l.id;
    const note = l.state === "ended" ? l.end_note : l.decision_note;
    return (
      <Fragment key={l.id}>
        <tr className={cn("border-border border-t", inHistory && "text-muted-foreground")}>
          <td className="py-2.5 pr-3 align-top tabular-nums">{l.seq ?? "—"}</td>
          <td className="py-2.5 pr-3 align-top">
            <button type="button" className="text-left" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : l.id)}>
              <span className={cn(!inHistory && "font-medium")}>{lineLabel(l)}</span>
              <span className="text-muted-foreground block sm:hidden">{day(l.signed_at)}</span>
            </button>
          </td>
          <td className="hidden py-2.5 pr-3 align-top sm:table-cell">{day(l.signed_at)}</td>
          <td className="hidden py-2.5 pr-3 text-right align-top tabular-nums sm:table-cell">{inHistory ? "—" : money(l.used_cents, l.currency)}</td>
          <td className={cn("py-2.5 text-right align-top tabular-nums", !inHistory && "font-semibold")}>
            {inHistory ? statusOf(l) : money(l.remaining_cents, l.currency)}
          </td>
        </tr>
        {expanded ? (
          <tr>
            <td colSpan={5} className="pb-3">
              <dl className="text-muted-foreground grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                {l.kind === "signed" ? (
                  <>
                    <dt>Rate</dt>
                    <dd>{l.fx_source === "identity" ? "US dollars, no conversion" : `${l.fx_rate} ${l.currency} per USD (ECB, ${shortDay(l.fx_date)}), frozen when sent`}</dd>
                  </>
                ) : null}
                <dt>Terms</dt>
                <dd>{l.terms_version}</dd>
                <dt>Disclosed range</dt>
                <dd>{`${bpsPct(l.fee_min_bps)}–${bpsPct(l.fee_max_bps)} of each voucher's price`}</dd>
                {l.signed_by_email ? (
                  <>
                    <dt>Signed by</dt>
                    <dd>{l.signed_by_email}</dd>
                  </>
                ) : null}
                {note ? (
                  <>
                    <dt>Note</dt>
                    <dd>{note}</dd>
                  </>
                ) : null}
              </dl>
            </td>
          </tr>
        ) : null}
      </Fragment>
    );
  };

  return (
    <details className="border-border group border-t text-sm">
      <summary className="text-muted-foreground flex cursor-pointer list-none items-center gap-4 py-3 pr-5 pl-[4.5rem] sm:pr-6 sm:pl-[4.75rem] [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{summary}</span>
        <CaretDownIcon size={16} className="transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="pr-5 pb-4 pl-[4.5rem] sm:pr-6 sm:pl-[4.75rem]">
        {live.length > 0 ? <p className="text-muted-foreground mb-2">Sales use the oldest line first.</p> : null}
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-muted-foreground text-left">
              <th className="py-2 pr-3 font-medium">#</th>
              <th className="py-2 pr-3 font-medium">Line</th>
              <th className="hidden py-2 pr-3 font-medium sm:table-cell">Signed</th>
              <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Used</th>
              <th className="py-2 text-right font-medium">Left</th>
            </tr>
          </thead>
          <tbody>
            {live.map((l) => row(l, false))}
            {history.map((l) => row(l, true))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
