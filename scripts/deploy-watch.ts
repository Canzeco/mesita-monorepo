// Deploy watch (MESITA-5433): on a 15 minute cron, read the Postgres and Edge
// Function logs since the last successful run (never under 90 minutes, never
// over 24 hours; MESITA-7667) for a missing column (42703), table
// (42P01) or function (42883). Each new one opens a GitHub issue (label
// deploy-watch) naming the code, the fingerprint, the functions that logged
// it and the last merge before it, and fails the run, so GitHub emails it.
// The repo is public: the failing query, the database user and the raw
// message never reach a GitHub issue or an Actions log. With LINEAR_API_KEY
// set it also files an Urgent Linear issue, which is where they go.
//
// The backstop for what the contract-drops guard (MESITA-5427) cannot see:
// plpgsql, trigger and cron readers, two merges landing before the first
// deploy, a failed integration run. The outages of 2026-10-27 (MESITA-2828)
// and 2026-12-02 (MESITA-5427) were found by Pato's screenshots.
//
// SQL run by hand through the Management API (application `mgmt-api`:
// agents, the SQL editor) is skipped: a typo there is no outage.
//
//   deno task deploy-watch            # needs SUPABASE_ACCESS_TOKEN, GH_TOKEN
//   deno task deploy-watch --dry-run  # prints, files nothing
//   deno task deploy-watch --dry-run --until=2026-12-02T20:20:00Z  # replay

/** Where a run starts reading: the last successful run's start less the overlap,
 *  at least WINDOW_MIN and at most MAX_HOURS before `end`. Pure. */
export function windowStart(end: Date, lastSuccess: string | null): Date {
  const floor = end.getTime() - MAX_HOURS * 3_600_000;
  const least = end.getTime() - WINDOW_MIN * 60_000;
  const last = lastSuccess ? Date.parse(lastSuccess) : NaN;
  if (Number.isNaN(last)) return new Date(least);
  return new Date(Math.max(floor, Math.min(least, last - OVERLAP_MIN * 60_000)));
}

/** [start, end) cut into consecutive spans of at most `hours`. Pure. */
export function slices(start: Date, end: Date, hours = SLICE_HOURS): Array<[Date, Date]> {
  const out: Array<[Date, Date]> = [];
  for (let t = start.getTime(); t < end.getTime(); t += hours * 3_600_000) {
    out.push([new Date(t), new Date(Math.min(end.getTime(), t + hours * 3_600_000))]);
  }
  return out;
}

export type Known = { body: string; state: string; closedAt?: string | null };

/** A finding needs no new issue when an open one carries its fingerprint, or a closed
 *  one was closed after the error last occurred: the wider window re-reads errors a
 *  human already closed, and those are not new. An error seen after the close is. Pure. */
export function alreadyKnown(f: { fingerprint: string; last: string }, issues: Known[]): boolean {
  const last = Date.parse(`${f.last.replace(" ", "T")}Z`);
  return issues.some((i) =>
    i.body.replace(/\r/g, "").split("\n").includes(`fingerprint: ${f.fingerprint}`) &&
    (i.state.toUpperCase() === "OPEN" || (!!i.closedAt && !Number.isNaN(last) && Date.parse(i.closedAt) >= last))
  );
}

/** The one cloud project (I-5); scripts/pipeline-audit.ts reads it from here. */
export const SUPABASE_PROJECT = "yjalywfzdelacdzccpgb";
const API = `https://api.supabase.com/v1/projects/${SUPABASE_PROJECT}`;
// The least a run reads. GitHub runs a "*/15" cron when it can: the runs of
// 2026-12-19..22 were 3 to 9.5 hours apart, so a fixed 90 minutes left most of
// the day unread (MESITA-7667). A run reads from the start of the last
// successful run, less OVERLAP_MIN, to now; the issue's fingerprint keeps the
// overlap from filing twice. MAX_HOURS bounds a first run or a long silence.
const WINDOW_MIN = 90;
const OVERLAP_MIN = 15;
const MAX_HOURS = 24;
// One log query spans at most this much, so a long window is several queries.
const SLICE_HOURS = 6;
const WORKFLOW = "deploy-watch.yml";
const ROW_CAP = 1000;
const LABEL = "deploy-watch";
const CODES = ["42703", "42P01", "42883"] as const;

type PgRow = { code: string; message: string; query: string; usr: string; app: string; n: number; first: string; last: string };
type FnRow = { function_id: string; message: string; n: number };
type Finding = PgRow & { fingerprint: string; functions: string[] };

/** One outage per code and message. Hex-free, digit-free, quote-free, so the same
 *  missing object always lands in the same issue. Pure. */
function fingerprint(code: string, message: string): string {
  return `${code} ${message.replace(/["']/g, "").replace(/\b[0-9a-f]{6,}\b|\d+/gi, "#").replace(/\s+/g, " ").trim()}`;
}

/** The functions whose own error log names the same missing object. Pure. */
function functionsFor(message: string, fnRows: FnRow[], names: Map<string, string>): string[] {
  const object = message.match(/"([^"]+)"/)?.[1] ?? message;
  const hit = fnRows.filter((r) => r.message.includes(object)).map((r) => names.get(r.function_id) ?? r.function_id);
  return [...new Set(hit)].sort();
}

/** Group the Postgres rows into findings, ad-hoc SQL dropped. Pure. */
function findingsOf(pg: PgRow[], fnRows: FnRow[], names: Map<string, string>): Finding[] {
  const out = new Map<string, Finding>();
  for (const r of pg) {
    if (r.app === "mgmt-api") continue;
    const fp = fingerprint(r.code, r.message);
    const prev = out.get(fp);
    if (prev) {
      prev.n += r.n;
      if (r.first < prev.first) prev.first = r.first;
      if (r.last > prev.last) prev.last = r.last;
      continue;
    }
    out.set(fp, { ...r, fingerprint: fp, functions: functionsFor(r.message, fnRows, names) });
  }
  return [...out.values()];
}

async function logs<T>(token: string, sql: string, start: Date, end: Date): Promise<T[]> {
  const url = new URL(`${API}/analytics/endpoints/logs`);
  url.searchParams.set("sql", sql);
  url.searchParams.set("iso_timestamp_start", start.toISOString());
  url.searchParams.set("iso_timestamp_end", end.toISOString());
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new Error(`logs ${res.status}: ${JSON.stringify(body?.error ?? body).slice(0, 300)}`);
  const rows = (body.result ?? []) as T[];
  // The endpoint returns about 1,000 rows and says nothing when it cut more (measured 2026-12-22).
  // These queries group, so a slice is a handful of rows; a full page means findings may be missing.
  if (rows.length >= ROW_CAP) console.log(`::warning::deploy-watch: ${rows.length} rows from one log query (${start.toISOString()} → ${end.toISOString()}): the result may be cut`);
  return rows;
}

async function functionNames(token: string): Promise<Map<string, string>> {
  const res = await fetch(`${API}/functions`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return new Map();
  const rows = (await res.json()) as Array<{ id: string; slug: string }>;
  return new Map(rows.map((r) => [r.id, r.slug]));
}

async function run(cmd: string, args: string[], input?: string): Promise<string> {
  const p = new Deno.Command(cmd, { args, stdin: input === undefined ? "null" : "piped", stdout: "piped", stderr: "piped" }).spawn();
  if (input !== undefined) {
    const w = p.stdin.getWriter();
    await w.write(new TextEncoder().encode(input));
    await w.close();
  }
  const out = await p.output();
  if (!out.success) throw new Error(`${cmd} ${args.slice(0, 2).join(" ")}: ${new TextDecoder().decode(out.stderr)}`);
  return new TextDecoder().decode(out.stdout).trim();
}

/** When the last successful run of this workflow started; null when gh cannot say,
 *  which reads the least window. */
async function lastSuccess(): Promise<string | null> {
  try {
    const rows = JSON.parse(
      await run("gh", ["run", "list", "--workflow", WORKFLOW, "--branch", "main", "--status", "success", "--limit", "1", "--json", "createdAt"]),
    ) as Array<{ createdAt: string }>;
    return rows[0]?.createdAt ?? null;
  } catch {
    return null;
  }
}

/** The last commit on main before the error was first seen. */
async function mergeBefore(iso: string): Promise<string> {
  try {
    return await run("git", ["log", "-1", `--before=${iso}Z`, "--format=%h %s", "origin/main"]) || "unknown";
  } catch {
    return "unknown";
  }
}

/** The public GitHub issue: no query, no database user, no raw message. */
function issueBody(f: Finding, merge: string): string {
  return [
    `**${f.code}** (see the fingerprint)`,
    "",
    `- Seen ${f.n}× between ${f.first} and ${f.last} UTC`,
    `- Functions that logged it: ${f.functions.length ? f.functions.map((x) => `\`${x}\``).join(", ") : "none found (a SQL function, trigger or cron)"}`,
    `- Last merge to main before it: ${merge}`,
    "",
    `fingerprint: ${f.fingerprint}`,
    "",
    "Filed by scripts/deploy-watch.ts (MESITA-5433). The failing query is in the Linear issue. Close it when fixed; the same error again opens a new one.",
  ].join("\n");
}

/** The private Linear issue: the public body plus what must not be public. */
function privateBody(f: Finding, merge: string): string {
  return [
    issueBody(f, merge),
    "",
    `Error: \`${f.message}\` (by \`${f.usr}\` via \`${f.app || "?"}\`)`,
    "",
    "Failing query:",
    "```sql",
    f.query.slice(0, 1500),
    "```",
  ].join("\n");
}

async function linear(key: string, query: string, variables: Record<string, unknown>) {
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  return await res.json().catch(() => null);
}

/** An issue on team Mesita, Urgent unless a priority is named (Linear: 1 Urgent … 4 Low);
 *  its identifier, or null. scripts/pipeline-audit.ts files its private numbers here too. */
export async function linearIssue(key: string, title: string, description: string, priority = 1): Promise<string | null> {
  const teams = await linear(key, `query { teams(filter: { key: { eq: "MESITA" } }) { nodes { id } } }`, {});
  const teamId = teams?.data?.teams?.nodes?.[0]?.id;
  if (!teamId) return null;
  const made = await linear(
    key,
    `mutation($i: IssueCreateInput!) { issueCreate(input: $i) { issue { identifier } } }`,
    { i: { teamId, title, description, priority } },
  );
  return made?.data?.issueCreate?.issue?.identifier ?? null;
}

async function main() {
  const dry = Deno.args.includes("--dry-run");
  const token = Deno.env.get("SUPABASE_ACCESS_TOKEN");
  if (!token) throw new Error("SUPABASE_ACCESS_TOKEN is not set");
  // --until=<ISO> replays the 90 minutes before it (with --dry-run, to test).
  const until = Deno.args.find((a) => a.startsWith("--until="))?.slice("--until=".length);
  const end = until ? new Date(until) : new Date();
  const start = windowStart(end, until ? null : await lastSuccess());
  const codes = CODES.map((c) => `'${c}'`).join(",");
  // Slice by slice, in order: findingsOf merges the same fingerprint across slices.
  const sliced = async <T>(sql: string): Promise<T[]> => {
    const rows: T[] = [];
    for (const [from, to] of slices(start, end)) rows.push(...await logs<T>(token, sql, from, to));
    return rows;
  };

  const [pg, fnRows, names] = await Promise.all([
    sliced<PgRow>(
      `select log_attributes['parsed.sql_state_code'] as code, event_message as message,
              any(log_attributes['parsed.query']) as query, any(log_attributes['parsed.user_name']) as usr,
              log_attributes['parsed.application_name'] as app, count() as n,
              toString(min(timestamp)) as first, toString(max(timestamp)) as last
       from logs where source = 'postgres_logs' and log_attributes['parsed.error_severity'] = 'ERROR'
         and log_attributes['parsed.sql_state_code'] in (${codes})
       group by code, message, app`,
    ),
    sliced<FnRow>(
      `select log_attributes['function_id'] as function_id, event_message as message, count() as n
       from logs where source = 'function_logs' and log_attributes['level'] = 'error'
         and event_message like '%does not exist%'
       group by function_id, event_message`,
    ),
    functionNames(token),
  ]);

  const findings = findingsOf(pg, fnRows, names);
  console.log(`deploy-watch: ${start.toISOString()} → ${end.toISOString()}: ${findings.length} missing-object error(s)`);
  if (findings.length === 0) return;

  const known = dry ? [] : JSON.parse(await run("gh", ["issue", "list", "--label", LABEL, "--state", "all", "--limit", "200", "--json", "body,state,closedAt"])) as Known[];
  let filed = 0;
  for (const f of findings) {
    const title = `Outage? ${f.fingerprint}`.slice(0, 200);
    if (alreadyKnown(f, known)) {
      console.log(`already filed: ${f.fingerprint}`);
      continue;
    }
    const merge = await mergeBefore(f.first);
    const body = issueBody(f, merge);
    console.log(`\n## ${title}`);
    if (dry) {
      console.log(privateBody(f, merge));
      continue;
    }
    if (filed === 0) await run("gh", ["label", "create", LABEL, "--color", "B60205", "--description", "Missing-object errors after a deploy (MESITA-5433)", "--force"]);
    const url = await run("gh", ["issue", "create", "--title", title, "--label", LABEL, "--body-file", "-"], body);
    console.log(`opened ${url}`);
    const key = Deno.env.get("LINEAR_API_KEY");
    if (key) console.log(`linear: ${await linearIssue(key, title, `${privateBody(f, merge)}\n\nGitHub: ${url}`) ?? "failed"}`);
    filed++;
  }
  // A failed run is GitHub's email to the repo owner.
  if (filed > 0) Deno.exit(1);
}

if (import.meta.main) await main();
