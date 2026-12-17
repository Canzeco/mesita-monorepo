import { Card } from "@/components/shell/Page";
import { INK } from "@/lib/monitor-columns";
import { cn } from "@/lib/utils";

// The numbers on top of a Monitor page (Views MESITA-4675, Visits and
// Vouchers MESITA-4677). The server synthesizes every number from the raw
// rows on this load (Rules §2); this only lays them out.
//
// One row of exactly four numbers (MESITA-6549, Pato: every Monitor page is
// one header, one row of four numbers, one table): label over number, four
// across from `xl`, two by two below it (MESITA-6550: a 2×2 block in one card
// on a phone and a narrow window alike). Each cell draws its right and
// bottom hairline; the grid's -mr-px -mb-px lets the card's rounded edge clip
// the outer ones. A total in two currencies is two lines in one cell
// (MESITA-5868); a cell may carry one quiet line under its number.

/** `ink` (MESITA-6544, Bids): green for money the place received. */
export type AnalyticsRow = [label: string, value: string, note?: string | null, ink?: "green" | "red"];
/** Exactly four, so every Monitor page reads the same. */
export type FourNumbers = [AnalyticsRow, AnalyticsRow, AnalyticsRow, AnalyticsRow];

/** Views and Likes have fewer (MESITA-7262): each says only its own. */
export type FewerNumbers = [AnalyticsRow, AnalyticsRow] | [AnalyticsRow, AnalyticsRow, AnalyticsRow];

/** Columns from `xl`; below it two by two, an odd first cell taking the row. */
const COLS = { 2: "", 3: "xl:grid-cols-3", 4: "xl:grid-cols-4" } as const;

export const count = (n: number) => n.toLocaleString("en-US");

export function AnalyticsCard({ rows }: { rows: FourNumbers | FewerNumbers }) {
  return (
    <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
      <dl className={cn("-mr-px -mb-px grid grid-cols-2", COLS[rows.length], rows.length === 3 && "max-xl:[&>*:first-child]:col-span-2")}>
        {rows.map(([label, value, note, ink]) => (
          <div key={label} className="border-hairline flex min-w-0 flex-col gap-1.5 border-r border-b p-4 sm:px-6 sm:py-5.5">
            <dt className="text-muted-foreground text-[0.8125rem]">{label}</dt>
            <dd className={cn("font-display text-2xl font-semibold sm:text-[2rem] sm:leading-tight break-words whitespace-pre-line tabular-nums", ink && INK[ink])}>{value}</dd>
            {note ? <dd className="text-muted-foreground text-[0.8125rem] tabular-nums">{note}</dd> : null}
          </div>
        ))}
      </dl>
    </Card>
  );
}
