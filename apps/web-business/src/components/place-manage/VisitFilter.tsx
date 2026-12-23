// Visits' filter (MESITA-7750): All · Reward · Bill, the system's
// SegmentedControl drawn as links, since each pick is its own address
// (?show=) and the server cuts the list, so a page of rows is always full.

import Link from "next/link";
import type { VisitPart } from "@/lib/monitor";
import { monitorPageHref } from "@/lib/monitor";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

const PARTS = [null, "reward", "bill"] as const;

export function VisitFilter({ placeId, value, query }: { placeId: string; value: VisitPart | null; query: Record<string, string | null | undefined> }) {
  return (
    <nav aria-label={word("monitor.visitPart.show")} className="bg-ds-fill rounded-ds-md p-ds-xs grid w-full max-w-sm grid-cols-3">
      {PARTS.map((p) => (
        <Link
          key={p ?? "all"}
          href={monitorPageHref(placeId, "visits", { ...query, show: p })}
          replace
          scroll={false}
          aria-current={value === p ? "true" : undefined}
          className={cn(
            "text-ds-subhead rounded-ds-sm flex min-h-11 items-center justify-center font-semibold",
            value === p ? "bg-ds-paper shadow-ds-segment" : "hover:bg-ds-fill-strong",
            FOCUS_RING_CLASS,
          )}
        >
          {word(`monitor.visitPart.${p ?? "all"}`)}
        </Link>
      ))}
    </nav>
  );
}
