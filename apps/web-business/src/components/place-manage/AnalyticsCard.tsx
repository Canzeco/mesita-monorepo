import { Card } from "@/components/shell/Page";
import { INK } from "@/lib/monitor-columns";
import { cn } from "@/lib/utils";

// The numbers on top of a Monitor page (Views MESITA-4675, Visits and
// Vouchers MESITA-4677). The server synthesizes every number from the raw
// rows on this load (Rules §2); this only lays them out.
//
// One row of exactly four numbers (MESITA-6549, Pato: every Monitor page is
// one header, one row of four numbers, one table): label over number, four
// across from `lg`, two by two below it (MESITA-6550: a 2×2 block in one card
// on a phone and a narrow window alike). Each cell draws its right and
// bottom hairline; the grid's -mr-px -mb-px lets the card's rounded edge clip
// the outer ones. A total in two currencies is two lines in one cell
// (MESITA-5868); a cell may carry one quiet line under its number.

/** `ink` (MESITA-6544, Bids): green for money the place received. */
export type AnalyticsRow = [label: string, value: string, note?: string | null, ink?: "green" | "red"];
/** Exactly four, so every Monitor page reads the same. */
export type FourNumbers = [AnalyticsRow, AnalyticsRow, AnalyticsRow, AnalyticsRow];

export const count = (n: number) => n.toLocaleString("en-US");

export function AnalyticsCard({ rows }: { rows: FourNumbers }) {
  return (
    <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
      <dl className="-mr-px -mb-px grid grid-cols-2 lg:grid-cols-4">
        {rows.map(([label, value, note, ink]) => (
          <div key={label} className="border-border min-w-0 border-r border-b px-4 py-4 sm:px-5">
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className={cn("font-display mt-1 text-2xl font-semibold break-words whitespace-pre-line tabular-nums", ink && INK[ink])}>{value}</dd>
            {note ? <dd className="text-muted-foreground mt-0.5 text-xs tabular-nums">{note}</dd> : null}
          </div>
        ))}
      </dl>
    </Card>
  );
}
