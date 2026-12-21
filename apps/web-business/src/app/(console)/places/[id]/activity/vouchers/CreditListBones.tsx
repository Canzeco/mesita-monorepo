import { Card } from "@/components/shell/Page";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

// The bones of Vouchers and Gifts while their read is out (MESITA-5787): the
// page's own shape, so nothing jumps when it lands. The Analytics grid on top
// (count cells, then the money cells a full row wide on a phone), then the
// table card: its header and six rows, the guest on the left and the figures
// right-aligned. On a phone only the guest and two columns show, so nothing
// scrolls sideways at 375 px; the rest join from sm.
const BAR = "bg-muted animate-pulse rounded-ds-xs";

export function CreditListBones({
  label,
  counts,
  wides,
  columns,
}: {
  /** The page's name, for the busy label. */
  label: string;
  /** How many count cells the Analytics grid has. */
  counts: number;
  /** How many money cells follow them. */
  wides: number;
  /** How many columns follow the guest. */
  columns: number;
}) {
  const cells = counts + wides;
  return (
    <div className="flex flex-col gap-4 sm:gap-6" aria-busy="true" aria-label={word("monitor.label.loading", { label })}>
      <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
        <div className={cn("-mr-px -mb-px grid grid-cols-2", cells % 3 === 0 ? "sm:grid-cols-3" : "sm:grid-cols-4")}>
          {Array.from({ length: cells }, (_, i) => (
            <div key={i} className={cn("border-border flex flex-col gap-2 border-r border-b px-4 py-4 sm:px-5", i >= counts && "col-span-2 sm:col-span-1")}>
              <div className={cn(BAR, "h-3.5 w-2/3")} />
              <div className={cn(BAR, "h-7", i >= counts ? "w-1/2" : "w-1/3")} />
            </div>
          ))}
        </div>
      </Card>
      <Card className="flex min-w-0 flex-col overflow-hidden p-0 sm:p-0">
        <BonesRow columns={columns} head />
        {Array.from({ length: 6 }, (_, i) => (
          <BonesRow key={i} columns={columns} />
        ))}
      </Card>
    </div>
  );
}

function BonesRow({ columns, head = false }: { columns: number; head?: boolean }) {
  return (
    <div className={cn("border-border flex items-center gap-6 border-b px-4 last:border-b-0 sm:px-5", head ? "py-3" : "py-4")}>
      <div className={cn(BAR, "shrink-0", head ? "h-3 w-12" : "h-4 w-28")} />
      {Array.from({ length: columns }, (_, i) => (
        <div
          key={i}
          className={cn(BAR, "flex-1", head ? "h-3" : "h-4", i >= 2 && "hidden sm:block", i === columns - 1 && "max-w-16")}
        />
      ))}
    </div>
  );
}
