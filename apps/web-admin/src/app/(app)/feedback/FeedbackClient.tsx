import { EmptyState, Notice, SectionCard } from "@/components/admin-ui";
import type { AdminAppFeedback, AdminPlaceReport } from "@/components/reports/types";
import { AppFeedbackRow } from "@/components/reports/AppFeedbackRow";
import { ReportRow } from "@/components/reports/ReportRow";
import { formatShortDate } from "@/lib/format";
import type { FeedbackCut } from "./actions";

// Activity › Feedback (Pato, MESITA-3024: "in admin create a Feedback page
// where you receive those logs. It's not interactive. You just receive the
// feedback"). One list since MESITA-3851 (Pato: "only feedback logs in
// general. don't separate into categories"): a guest's report from a place's
// three dots and their app feedback from Settings › Send feedback, merged
// newest first. A report's row still names its place; nothing here resolves,
// clears or answers anything.

type Item =
  | { kind: "report"; at: string; report: AdminPlaceReport }
  | { kind: "app"; at: string; feedback: AdminAppFeedback };

/** One line per capped kind (MESITA-6000): which kind is cut, at the cap its
 *  EF returned, and from when, since the merged timeline has no boundary of
 *  its own. */
function cutLine(kind: string, cut: NonNullable<FeedbackCut>): string {
  const from = cut.oldest ? `, back to ${formatShortDate(cut.oldest)}; older ones are not shown` : "";
  return `${kind}: the latest ${cut.cap.toLocaleString("en-US")} only${from}.`;
}

export function FeedbackClient({
  reports,
  cut,
  loadError,
  appFeedback,
  appCut,
  appLoadError,
}: {
  reports: AdminPlaceReport[];
  cut: FeedbackCut;
  loadError: string | null;
  appFeedback: AdminAppFeedback[];
  appCut: FeedbackCut;
  appLoadError: string | null;
}) {
  const items: Item[] = [
    ...reports.map((r): Item => ({ kind: "report", at: r.created_at, report: r })),
    ...appFeedback.map((f): Item => ({ kind: "app", at: f.created_at, feedback: f })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  // Keyed by source, never by the message: two equal messages stay two.
  const errors = (
    [
      ["reports", loadError],
      ["app", appLoadError],
    ] as const
  ).filter((e): e is readonly ["reports" | "app", string] => e[1] !== null);
  const cuts = [
    cut ? cutLine("Place reports", cut) : null,
    appCut ? cutLine("App feedback", appCut) : null,
  ].filter((l): l is string => l !== null);

  // Design pass (MESITA-5738): the count sits in the card's right slot, an
  // error is an explicit error Notice, and the list starts below the header.
  return (
    <SectionCard
      title="All feedback"
      right={
        items.length > 0 ? (
          <span className="text-muted-foreground type-meta tabular-nums">
            {items.length === 1 ? "1 item" : `${items.length} items`}
          </span>
        ) : undefined
      }
    >
      {errors.map(([source, e]) => (
        <Notice key={source} tone="error" className="mt-4">
          Couldn&apos;t load {source === "reports" ? "place reports" : "app feedback"}: {e}
        </Notice>
      ))}
      {items.length === 0 ? (
        errors.length === 0 ? <EmptyState>No feedback yet.</EmptyState> : null
      ) : (
        <ul className="mt-4 flex min-w-0 flex-col" aria-label="Feedback, newest first">
          {items.map((item) =>
            item.kind === "report" ? (
              <ReportRow key={`r-${item.report.id}`} report={item.report} showPlace />
            ) : (
              <AppFeedbackRow key={`a-${item.feedback.id}`} feedback={item.feedback} />
            ),
          )}
        </ul>
      )}
      {cuts.map((line) => (
        <p key={line} className="text-muted-foreground mt-3 type-meta">
          {line}
        </p>
      ))}
    </SectionCard>
  );
}
