import { EmptyState } from "@/components/admin-ui";
import { formatAbsoluteUtc } from "@/lib/format";

// One feed row: the time over the line on a phone, side by side from sm. A
// long machine string breaks inside the row instead of widening the card.
export function ActivityFeedList({
  items,
  emptyLabel = "No recent activity in this window.",
}: {
  items: Array<{ id: string; at: string; line: string }>;
  emptyLabel?: string;
}) {
  if (items.length === 0) {
    return <EmptyState className="px-ds-lg">{emptyLabel}</EmptyState>;
  }
  return (
    <ol className="max-h-[50vh] overflow-y-auto">
      {items.map((item) => (
        <li
          key={item.id}
          className="border-ds-separator grid gap-ds-xs border-b px-ds-lg py-ds-md last:border-b-0 sm:grid-cols-[9.5rem_1fr] sm:items-baseline sm:gap-ds-md sm:py-ds-md"
        >
          <time className="text-ds-muted font-mono tabular-nums text-ds-caption-2" dateTime={item.at}>
            {formatAbsoluteUtc(item.at)}
          </time>
          <p className="min-w-0 text-ds-subhead leading-relaxed wrap-anywhere">{item.line}</p>
        </li>
      ))}
    </ol>
  );
}
