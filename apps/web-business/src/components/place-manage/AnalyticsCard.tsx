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
// (MESITA-5868). Every cell says what its number means in one quiet line
// (MESITA-7470, Pato: "always a short explanation explaining what each means").

/** `ink` (MESITA-6544, Bids): green for money the place received. */
type AnalyticsRow = [label: string, value: string, note: string, ink?: "green" | "red"];
/** Exactly four, so every Monitor page reads the same. */
export type FourNumbers = [AnalyticsRow, AnalyticsRow, AnalyticsRow, AnalyticsRow];
/** Engagement only: Views · Clicks · Likes (MESITA-7496). Three across from `sm`, stacked below it. */
type ThreeNumbers = [AnalyticsRow, AnalyticsRow, AnalyticsRow];

export const count = (n: number) => n.toLocaleString("en-US");

export function AnalyticsCard({ rows }: { rows: FourNumbers | ThreeNumbers }) {
  return (
    <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
      <dl className={cn("-mr-px -mb-px grid", rows.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2 xl:grid-cols-4")}>
        {rows.map(([label, value, note, ink]) => (
          <div key={label} className="border-hairline flex min-w-0 flex-col gap-2 border-r border-b p-4 sm:px-6 sm:py-6">
            <dt className="text-muted-foreground text-ds-footnote">{label}</dt>
            <dd className={cn("font-display text-ds-title-2 font-semibold sm:text-ds-large-title sm:leading-tight break-words whitespace-pre-line tabular-nums", ink && INK[ink])}>{value}</dd>
            <dd className="text-muted-foreground text-ds-footnote tabular-nums">{note}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
