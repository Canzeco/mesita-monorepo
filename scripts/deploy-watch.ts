// Deploy watch (MESITA-5433): every 15 minutes, read the last 90 minutes of
// Postgres and Edge Function logs for a missing column (42703), table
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

/** The one cloud project (I-5); scripts/pipeline-audit.ts reads it from here. */
export const SUPABASE_PROJECT = "yjalywfzdelacdzccpgb";
const API = `https://api.supabase.com/v1/projects/${SUPABASE_PROJECT}`;
// Wider than the 15 minute cron gap, so a skipped or delayed run loses nothing;
// the open issue's fingerprint keeps the overlap from filing twice.
const WINDOW_MIN = 90;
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
  return (body.result ?? []) as T[];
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
  // --until=<ISO> replays an older 90 minutes (with --dry-run, to test).
  const until = Deno.args.find((a) => a.startsWith("--until="))?.slice("--until=".length);
  const end = until ? new Date(until) : new Date();
  const start = new Date(end.getTime() - WINDOW_MIN * 60_000);
  const codes = CODES.map((c) => `'${c}'`).join(",");

  const [pg, fnRows, names] = await Promise.all([
    logs<PgRow>(
      token,
      `select log_attributes['parsed.sql_state_code'] as code, event_message as message,
              any(log_attributes['parsed.query']) as query, any(log_attributes['parsed.user_name']) as usr,
              log_attributes['parsed.application_name'] as app, count() as n,
              toString(min(timestamp)) as first, toString(max(timestamp)) as last
       from logs where source = 'postgres_logs' and log_attributes['parsed.error_severity'] = 'ERROR'
         and log_attributes['parsed.sql_state_code'] in (${codes})
       group by code, message, app`,
      start,
      end,
    ),
    logs<FnRow>(
      token,
      `select log_attributes['function_id'] as function_id, event_message as message, count() as n
       from logs where source = 'function_logs' and log_attributes['level'] = 'error'
         and event_message like '%does not exist%'
       group by function_id, event_message`,
      start,
      end,
    ),
    functionNames(token),
  ]);

  const findings = findingsOf(pg, fnRows, names);
  console.log(`deploy-watch: ${start.toISOString()} → ${end.toISOString()}: ${findings.length} missing-object error(s)`);
  if (findings.length === 0) return;

  const open = dry ? [] : JSON.parse(await run("gh", ["issue", "list", "--label", LABEL, "--state", "open", "--limit", "100", "--json", "body"])) as Array<{ body: string }>;
  let filed = 0;
  for (const f of findings) {
    const title = `Outage? ${f.fingerprint}`.slice(0, 200);
    if (open.some((i) => i.body.includes(`fingerprint: ${f.fingerprint}`))) {
      console.log(`already open: ${f.fingerprint}`);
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
