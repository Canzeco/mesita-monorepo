"use client";

import { INSET_CLASS } from "@/components/admin-ui/classes";
import { useState } from "react";
import { Bug, RefreshCw } from "lucide-react";
import { Button, ChoicePill, EmptyState, Notice, SectionCard, Stat } from "@/components/admin-ui";
import type { ActionResult } from "@/lib/action-result";
import { formatDateTime, money } from "@/lib/format";
import { getApifyUsage } from "./actions";
import { APIFY_WINDOWS, type ApifyScraper, type ApifyUsage, type ApifyWindow } from "./apify-usage";

// Dollars in the one format; `digits` only where a cost goes below a cent.
const usd = (v: number | null, digits?: number) => money(v === null ? null : v * 100, "USD", { digits });
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const when = (iso: string | null) => (iso ? formatDateTime(iso) : "—");
// Round once, then split: 119.6 s reads "2m 0s", never "1m 60s".
function secs(v: number | null): string {
  if (v === null) return "—";
  const t = Math.round(v);
  return t >= 60 ? `${Math.floor(t / 60)}m ${t % 60}s` : `${t}s`;
}

function rateTone(rate: number | null): string {
  if (rate === null) return "text-ds-muted";
  if (rate >= 0.95) return "text-ds-status-green-ink";
  if (rate >= 0.8) return "text-ds-status-amber-ink";
  return "text-ds-danger";
}

function DailyBars({ daily }: { daily: ApifyUsage["month"]["daily"] }) {
  if (daily.length === 0) return null;
  const max = Math.max(...daily.map((d) => d.spendUsd), 0.0001);
  const total = daily.reduce((a, d) => a + d.spendUsd, 0);
  const peak = daily.reduce((a, d) => (d.spendUsd > a.spendUsd ? d : a), daily[0]);
  const summary =
    `Spend per day from ${daily[0].date} to ${daily[daily.length - 1].date}: ` +
    `${usd(total)} over ${daily.length} days, highest ${usd(peak.spendUsd, 3)} on ${peak.date}.`;
  return (
    <div>
      <p className="text-ds-muted text-ds-eyebrow uppercase font-semibold">
        Spend per day, this billing cycle
      </p>
      <div role="img" aria-label={summary} className="mt-ds-sm flex h-20 items-end gap-0.5">
        {daily.map((d) => (
          <div
            key={d.date}
            title={`${d.date} · ${usd(d.spendUsd, 3)}`}
            className="bg-ds-faint hover:bg-ds-ink min-h-px flex-1 rounded-ds-sm"
            style={{ height: `${(d.spendUsd / max) * 100}%` }}
          />
        ))}
      </div>
      <div className="text-ds-muted text-ds-caption-2 mt-ds-xs flex justify-between">
        <span>{daily[0].date}</span>
        <span>{daily[daily.length - 1].date}</span>
      </div>
    </div>
  );
}

function ScraperCard({ s }: { s: ApifyScraper }) {
  const problems = s.failed + s.timedOut + s.aborted;
  return (
    // A container: its four stats sit in one row only when the card itself is
    // wide enough, so a half-width card on a laptop never squeezes the numerals.
    <div className={`${INSET_CLASS} @container flex min-w-0 flex-col gap-ds-md`}>
      <div className="flex items-start justify-between gap-ds-md">
        <div className="min-w-0">
          <h3 className="font-sans truncate text-ds-subhead font-semibold">{s.label}</h3>
          <p className="text-ds-muted mt-ds-xs text-ds-caption-1 leading-relaxed">{s.use}</p>
          <p className="text-ds-muted text-ds-caption-2 mt-ds-xs font-mono break-all">{s.actor}</p>
        </div>
        <span className={`shrink-0 text-ds-headline font-semibold tabular-nums ${rateTone(s.successRate)}`}>
          {pct(s.successRate)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-ds-md gap-y-ds-lg @lg:grid-cols-4">
        <Stat label="Runs" value={String(s.runs)} hint={s.running ? `${s.running} running` : undefined} />
        <Stat label="Spend" value={usd(s.spendUsd)} />
        <Stat label="Per run" value={usd(s.avgCostUsd, 4)} />
        <Stat label="Avg time" value={secs(s.avgDurationSec)} />
      </div>
      <div className="text-ds-muted text-ds-caption-2 flex flex-wrap gap-x-ds-md gap-y-ds-xs">
        <span className="text-ds-status-green-ink">{s.succeeded} succeeded</span>
        <span className={s.failed ? "text-ds-danger" : undefined}>{s.failed} failed</span>
        <span className={s.timedOut ? "text-ds-status-amber-ink" : undefined}>{s.timedOut} timed out</span>
        <span>{s.aborted} aborted</span>
      </div>
      <div className="text-ds-muted text-ds-caption-2 flex flex-wrap gap-x-ds-md gap-y-ds-xs">
        <span>Last run {when(s.lastRunAt)}</span>
        {problems > 0 ? (
          <span className="text-ds-danger">
            Last problem {when(s.lastFailureAt)} · {s.lastFailureStatus}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function ApifyUsagePanel({ initial }: { initial: ActionResult<{ usage: ApifyUsage }> }) {
  const [usage, setUsage] = useState<ApifyUsage | null>(initial.ok ? initial.usage : null);
  const [error, setError] = useState<string | null>(initial.ok ? null : initial.error);
  const [days, setDays] = useState<ApifyWindow>(30);
  const [loading, setLoading] = useState(false);

  // The pill moves only when the new window's numbers arrive: a failed read
  // keeps the old window selected beside the old numbers and shows the error.
  async function load(next: ApifyWindow) {
    setLoading(true);
    const r = await getApifyUsage(next).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (r.ok) {
      setDays(next);
      setUsage(r.usage);
      setError(null);
    } else {
      setError(r.error);
    }
    setLoading(false);
  }

  const m = usage?.month;
  const scraperSpend = usage?.scrapers.reduce((a, s) => a + s.spendUsd, 0) ?? 0;

  return (
    <SectionCard
      icon={<Bug />}
      title="Apify"
      subtitle="Every scraper Mesita runs on Apify, read from Apify's own run list: what it cost and how often it worked. It counts the Supabase and the Render callers alike. Google images come from Google Places, not Apify, so they have no row here."
      right={
        <Button
          tone="secondary"
          size="sm"
          pending={loading}
          icon={<RefreshCw className="h-3 w-3" />}
          onClick={() => void load(days)}
        >
          Refresh
        </Button>
      }
    >
      <div className="flex flex-col gap-ds-lg" aria-busy={loading}>
        {error ? <Notice tone="error">{error}</Notice> : null}

        {m ? (
          <div className="grid gap-ds-sm sm:grid-cols-3">
            <Stat
              label="This billing cycle"
              value={usd(m.spendUsd)}
              hint={m.cycleStart ? `since ${m.cycleStart.slice(0, 10)}` : undefined}
            />
            <Stat
              label="Monthly limit"
              value={usd(m.limitUsd)}
              hint={m.limitUsd && m.spendUsd !== null
                ? `${Math.round((m.spendUsd / m.limitUsd) * 100)}% used`
                : undefined}
            />
            <Stat
              label="Cycle ends"
              value={m.cycleEnd ? m.cycleEnd.slice(0, 10) : "—"}
            />
          </div>
        ) : null}

        {m ? <DailyBars daily={m.daily} /> : null}

        <div className="flex flex-wrap items-center gap-ds-sm">
          <span className="text-ds-muted text-ds-caption-1">Runs started in the last</span>
          {APIFY_WINDOWS.map((w) => (
            <ChoicePill key={w} active={days === w} disabled={loading} onClick={() => void load(w)}>
              {w === 1 ? "24 hours" : `${w} days`}
            </ChoicePill>
          ))}
        </div>

        {usage ? (
          <>
            {usage.scrapers.length > 0 ? (
              <div className={`grid gap-ds-md transition-opacity md:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
                {usage.scrapers.map((s) => <ScraperCard key={s.key} s={s} />)}
              </div>
            ) : (
              <EmptyState>No Apify scraper ran in this window.</EmptyState>
            )}
            <p className="text-ds-muted text-ds-caption-2">
              {usd(scraperSpend)} across these scrapers in the window
              {usage.other.runs > 0
                ? ` · ${usage.other.runs} runs of other actors, ${usd(usage.other.spendUsd)}`
                : ""}
              {usage.truncated ? " · more than 10,000 runs, oldest not counted" : ""}
              {` · read ${formatDateTime(usage.checkedAt)}`}
            </p>
            {usage.monthError ? (
              <p className="text-ds-danger text-ds-caption-2">
                The month&apos;s spend or limit could not be read from Apify ({usage.monthError}); the month figures above are not zero, they are unknown.
              </p>
            ) : null}
            {usage.unresolvedScrapers.length > 0 ? (
              <p className="text-ds-danger text-ds-caption-2">
                Apify did not resolve {usage.unresolvedScrapers.join(", ")}: its runs are not counted per scraper.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </SectionCard>
  );
}
