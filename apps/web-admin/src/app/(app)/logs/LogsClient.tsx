"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Workflow, History, RefreshCw } from "lucide-react";
import {
  Button,
  Chip,
  type ChipTone,
  Collapsible,
  EmptyState,
  Notice,
  SearchField,
  SectionCard,
} from "@/components/admin-ui";
import { ActivityFeedList } from "@/components/activity/ActivityFeedList";
import { formatAbsoluteUtc } from "@/lib/format";
import type { ActionResult } from "@/lib/action-result";
import type { ActivitySummary } from "@/lib/activity-summary-types";
import { getActivitySummary } from "@/lib/activity-summary";
import { listLogs, type ListLogsResult } from "./actions";
import { filterLines, type LogLine } from "./filter";

const POLL_MS = 60_000;

function levelTone(level: string | null): ChipTone {
  const name = (level ?? "").toLowerCase();
  if (name === "error" || name === "fatal") return "danger";
  if (name === "warn" || name === "warning") return "warning";
  return "neutral";
}

// An error or warning line wears its tone across the whole row, not only on
// its chip, so it stands out while scrolling. The time and the level share one
// line on a phone; from sm they are columns.
const ROW_TONE: Record<ChipTone, string> = {
  danger: "bg-destructive/5",
  warning: "bg-warning-subtle/40",
  success: "",
  neutral: "",
};

function RenderLine({ line }: { line: LogLine }) {
  const tone = levelTone(line.level);
  return (
    <li
      className={[
        "border-border/60 grid gap-1.5 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[9.5rem_5rem_1fr] sm:items-baseline sm:gap-3 sm:py-2.5",
        ROW_TONE[tone],
      ].join(" ")}
    >
      <div className="flex items-center gap-2 sm:contents">
        <time className="text-muted-foreground font-mono tabular-nums type-meta" dateTime={line.timestamp}>
          {formatAbsoluteUtc(line.timestamp)}
        </time>
        <Chip tone={tone} className="w-fit">
          {line.level ?? "line"}
        </Chip>
      </div>
      <div className="min-w-0">
        {line.task ? (
          <p className="text-muted-foreground mb-0.5 type-meta wrap-anywhere">{line.task}</p>
        ) : null}
        <p className="font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">
          {line.message || "—"}
        </p>
      </div>
    </li>
  );
}

export function LogsClient({
  initialLogs,
  initialSummary,
}: {
  initialLogs: ListLogsResult;
  initialSummary: ActionResult<ActivitySummary>;
}) {
  const [summary, setSummary] = useState<ActivitySummary | null>(
    initialSummary.ok ? initialSummary : null,
  );
  const [summaryError, setSummaryError] = useState<string | null>(
    initialSummary.ok ? null : initialSummary.error,
  );
  const [lines, setLines] = useState<LogLine[]>(initialLogs.ok ? initialLogs.lines : []);
  const [query, setQuery] = useState("");
  const [logsError, setLogsError] = useState<string | null>(
    initialLogs.ok ? null : initialLogs.error,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(initialLogs.ok ? initialLogs.hasMore : false);
  const [cap, setCap] = useState<number | null>(initialLogs.ok ? initialLogs.cap : null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    try {
      const [logsResult, summaryResult] = await Promise.all([
        listLogs(),
        getActivitySummary(),
      ]);
      if (!logsResult.ok) setLogsError(logsResult.error);
      else {
        setLogsError(null);
        setLines(logsResult.lines);
        setHasMore(logsResult.hasMore);
        setCap(logsResult.cap);
      }
      if (!summaryResult.ok) setSummaryError(summaryResult.error);
      else {
        setSummaryError(null);
        setSummary(summaryResult);
      }
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void refresh();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const shown = useMemo(() => filterLines(lines, query), [lines, query]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground type-meta">Updates every minute.</span>
        <Button
          tone="secondary"
          size="sm"
          pending={refreshing}
          onClick={() => void refresh()}
          icon={<RefreshCw className="h-3.5 w-3.5" />}
        >
          Refresh
        </Button>
      </div>

      <SectionCard
        icon={<History />}
        title="Recent activity"
        right={
          summary ? (
            <span className="text-muted-foreground tabular-nums type-meta">
              {summary.recentFeed.length} {summary.recentFeed.length === 1 ? "item" : "items"}
            </span>
          ) : null
        }
      >
        {summaryError ? <Notice className="mt-4">{summaryError}</Notice> : null}
        {summary ? (
          <div className="border-border mt-4 overflow-hidden rounded-xl border">
            <ActivityFeedList items={summary.recentFeed} />
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        icon={<Workflow />}
        title="Enrichment workflow"
        subtitle="Raw lines from the last day, for deep debugging."
      >
        <Collapsible summary="Show lines">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="Filter lines"
            aria-label="Filter lines"
            className="mb-4 w-full"
          />
          {logsError ? <Notice className="mb-4">{logsError}</Notice> : null}
          {logsError && lines.length === 0 ? null : (
            <div className="text-muted-foreground mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 type-meta">
              <span className="tabular-nums">
                {shown.length} {shown.length === 1 ? "line" : "lines"}
              </span>
              {hasMore ? (
                <span>{cap ? `Newest ${cap}. ` : "Only the newest. "}Older lines were left off.</span>
              ) : null}
            </div>
          )}
          {shown.length === 0 ? (
            logsError ? null : (
              <EmptyState>
                {lines.length === 0
                  ? "No lines in the last day."
                  : "No lines match that filter."}
              </EmptyState>
            )
          ) : (
            <ol className="border-border bg-card max-h-[60vh] overflow-y-auto rounded-xl border">
              {shown.map((line) => <RenderLine key={line.id} line={line} />)}
            </ol>
          )}
        </Collapsible>
      </SectionCard>
    </div>
  );
}
