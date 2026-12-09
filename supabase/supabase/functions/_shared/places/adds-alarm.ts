// The adds alarm (MESITA-6478, pricing plan step 3 / F3): once go-live (C20)
// turns the free add paths off, the $10 paywall may cut catalog growth. Every
// week cron-adds-alarm counts places added (the add funnel's place_added
// rows, every door) over the last 14 days against the four weeks before
// them, and files a Linear issue for Pato when adds fell by more than half.
// Turning free adds back on stays his call; nothing here changes a switch.
//
// FAILS CLOSED: filing needs LINEAR_API_KEY in the EF secrets (needs-human).
// Without it the alarm files nothing, logs `linear_key_missing` with the
// numbers, and the cron answers 503 so cron_http_failures_scan lists the run.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The window that is judged. */
export const ALARM_WINDOW_DAYS = 14;
/** The baseline before it: four weeks. */
export const BASELINE_DAYS = 28;
/** Adds below this share of the baseline's 14-day rate ring the alarm. */
export const ALARM_SHARE = 0.5;
/** A baseline this thin says nothing: no alarm below it (per 14 days). */
export const MIN_BASELINE_PER_WINDOW = 4;
/** The Mesita team in Linear; LINEAR_TEAM_ID overrides it. */
export const MESITA_LINEAR_TEAM = "1baaf77b-02b4-42f5-a448-920d83ca3ac5";

export type AddsCounts = { recent: number; baseline: number };

export type AlarmVerdict = {
  ring: boolean;
  recent: number;
  baseline: number;
  /** The baseline's rate over one 14-day window. */
  expected: number;
  /** How far adds fell against `expected`, 0–100 (0 when they did not). */
  dropPct: number;
};

/** Ring when the last 14 days added under half of the baseline's 14-day
 *  rate, and the baseline is thick enough to mean it. Pure. */
export function addsAlarmVerdict(c: AddsCounts): AlarmVerdict {
  const expected = (c.baseline * ALARM_WINDOW_DAYS) / BASELINE_DAYS;
  const dropPct = expected > 0 ? Math.max(0, Math.round((1 - c.recent / expected) * 100)) : 0;
  const ring = expected >= MIN_BASELINE_PER_WINDOW && c.recent < expected * ALARM_SHARE;
  return { ring, recent: c.recent, baseline: c.baseline, expected, dropPct };
}

/** place_added rows in [fromMs, toMs), counted by the database. */
async function countAdded(admin: SupabaseClient, fromMs: number, toMs: number): Promise<number> {
  const { count, error } = await admin
    .from("funnel_events")
    .select("id", { count: "exact", head: true })
    .eq("funnel", "add")
    .eq("step", "place_added")
    .gte("created_at", new Date(fromMs).toISOString())
    .lt("created_at", new Date(toMs).toISOString());
  if (error) throw new Error(`funnel_events count: ${error.message}`);
  return count ?? 0;
}

/** The two windows ending at `nowMs`. */
export async function readAddsCounts(admin: SupabaseClient, nowMs: number): Promise<AddsCounts> {
  const split = nowMs - ALARM_WINDOW_DAYS * DAY_MS;
  const [recent, baseline] = await Promise.all([
    countAdded(admin, split, nowMs),
    countAdded(admin, split - BASELINE_DAYS * DAY_MS, split),
  ]);
  return { recent, baseline };
}

/** The issue Pato reads. Pure. */
export function alarmIssue(v: AlarmVerdict, nowMs: number): { title: string; description: string } {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  return {
    title: `Adds fell ${v.dropPct}% in the last 14 days (adds alarm, ${day})`,
    description: [
      `The weekly adds alarm (cron-adds-alarm, MESITA-6478) rang on ${day}.`,
      "",
      `- Places added in the last 14 days: **${v.recent}**`,
      `- The 4 weeks before: **${v.baseline}** (${v.expected.toFixed(1)} per 14 days)`,
      `- Drop: **${v.dropPct}%** (the alarm rings past 50%)`,
      "",
      "Counted from the add funnel's place_added rows, every door. Turning the free add paths back on is your call (pricing plan step 3); nothing was changed.",
    ].join("\n"),
  };
}

export type FileResult = { filed: true; identifier: string | null; url: string | null } | { filed: false; code: string; error?: string };

/** issueCreate in Linear. No key: nothing is sent (fails closed). */
export async function fileLinearIssue(
  issue: { title: string; description: string },
  env: { apiKey: string | null; teamId: string; assigneeId: string | null },
  fetcher: typeof fetch = fetch,
): Promise<FileResult> {
  if (!env.apiKey) return { filed: false, code: "linear_key_missing" };
  const input: Record<string, unknown> = { teamId: env.teamId, title: issue.title, description: issue.description };
  if (env.assigneeId) input.assigneeId = env.assigneeId;
  try {
    const res = await fetcher("https://api.linear.app/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: env.apiKey },
      body: JSON.stringify({
        query: "mutation AddsAlarm($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }",
        variables: { input },
      }),
    });
    const body = (await res.json().catch(() => null)) as
      | { data?: { issueCreate?: { success?: boolean; issue?: { identifier?: string; url?: string } } }; errors?: unknown }
      | null;
    const made = body?.data?.issueCreate;
    if (!res.ok || !made?.success) return { filed: false, code: "linear_refused", error: `${res.status} ${JSON.stringify(body?.errors ?? null).slice(0, 300)}` };
    return { filed: true, identifier: made.issue?.identifier ?? null, url: made.issue?.url ?? null };
  } catch (err) {
    return { filed: false, code: "linear_unreachable", error: String(err) };
  }
}
