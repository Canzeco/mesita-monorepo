import { Card } from "@/components/shell/Page";
import { cn } from "@/lib/utils";

// The Analytics card on top of a Monitor page (Views MESITA-4675, Visits and
// Vouchers MESITA-4677). The server synthesizes every number from the raw
// rows on this load (Rules §2); this only lays them out.
//
// A hairline grid in one card (MESITA-5367, Pato: "instead of rows use a
// grid"): label over number, 2 across on a phone, then 3 when the count
// divides by 3 (Views, Visits) or 4 (Vouchers). Each cell draws its right and
// bottom hairline; the grid's -mr-px -mb-px lets the card's rounded edge clip
// the outer ones, so a short last row leaves blank card, not a border strip.
// A wide (money) cell takes a full row on a phone so an amount never wraps;
// a total in two currencies is two lines in one cell (MESITA-5868).

export type AnalyticsRow = [label: string, value: string, wide?: "wide"];

export const count = (n: number) => n.toLocaleString("en-US");

export function AnalyticsCard({ rows }: { rows: AnalyticsRow[] }) {
  return (
    <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
      <dl
        className={cn(
          "-mr-px -mb-px grid grid-cols-2",
          rows.length % 3 === 0 ? "sm:grid-cols-3" : "sm:grid-cols-4",
        )}
      >
        {rows.map(([label, value, wide]) => (
          <div
            key={label}
            className={cn(
              "border-border min-w-0 border-r border-b px-4 py-4 sm:px-5",
              wide && "col-span-2 sm:col-span-1",
            )}
          >
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="font-display mt-1 text-2xl font-semibold break-words whitespace-pre-line tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
