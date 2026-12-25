// deploy-proof (MESITA-5904): after a push to main, the cloud holds every
// function config.toml declares, and every function whose code the push
// changed was redeployed after it.
//
// The Supabase GitHub integration is the one deployer, and its check reports
// success even when its calls to Supabase's API fail (2026-12-05: 502s on
// several main commits, new functions missing for a while). So proof comes
// from the cloud itself: `supabase functions list` after the push. A function
// "changed" when a file its index.ts reaches through relative imports is in
// the push's diff; the integration redeploys exactly those, since it uploads
// a bundle only when the bundle differs. Type-only imports are left out: they
// are not in the bundle.
//
// Migrations are the other half (MESITA-7668): the same integration applies
// them, and nothing read whether one reached the ledger
// (supabase_migrations.schema_migrations). The proof owes the ledger the
// newest version at the pushed commit and every version the push added.
//
// Both halves are judged against main as it is at judge time: run 50770129442
// went red for two functions a commit 19 seconds later deleted. What main no
// longer holds, the cloud no longer owes.
//
// Pure logic only; supabase/scripts/check-deploy-proof.ts reads git and the
// cloud and prints. scripts/main-health.ts reads the ledger with the same
// helpers.

export const FUNCTIONS = "supabase/supabase/functions";

/** A function as `supabase functions list -o json` prints it. */
export interface CloudFunction {
  slug: string;
  status: string;
  /** Milliseconds since the epoch. */
  updated_at: number;
  version?: number;
}

/** The [functions.<name>] blocks of config.toml, in file order. */
export function declaredFunctions(configToml: string): string[] {
  const names: string[] = [];
  for (const m of configToml.matchAll(/^\[functions\.([^\].\s]+)\]\s*$/gm)) names.push(m[1]);
  return names;
}

const STATIC_IMPORT = /^[ \t]*(?:import|export)(\s+type\b)?\s*(?:[\w$*{}\s,]+?\s*from\s*)?["']([^"'\n]+)["']/gm;
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"'\n]+)["']\s*\)/g;

/** The relative specifiers a module loads at run time, in source order.
 *  `import type` / `export type` statements are skipped. */
export function relativeImports(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(STATIC_IMPORT)) if (!m[1] && isRelative(m[2])) out.push(m[2]);
  for (const m of source.matchAll(DYNAMIC_IMPORT)) if (isRelative(m[1])) out.push(m[1]);
  return out;
}

function isRelative(spec: string): boolean {
  return spec.startsWith("./") || spec.startsWith("../");
}

/** `spec` resolved against the module at `from` (both repo-relative, posix). */
export function resolveRelative(from: string, spec: string): string {
  const parts = from.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/** Every repo file `entry` reaches through relative imports, `entry`
 *  included. `read` returns a file's text, or null when it is not there. */
export function moduleGraph(entry: string, read: (path: string) => string | null): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const path = todo.pop()!;
    if (seen.has(path)) continue;
    seen.add(path);
    if (!/\.(ts|tsx|js|mjs|jsx)$/.test(path)) continue;
    const src = read(path);
    if (src === null) continue;
    for (const spec of relativeImports(src)) todo.push(resolveRelative(path, spec));
  }
  return seen;
}

/** The declared functions whose graph holds a changed file, sorted. */
export function changedFunctions(graphs: Map<string, Set<string>>, changedFiles: Iterable<string>): string[] {
  const changed = new Set(changedFiles);
  const out: string[] = [];
  for (const [name, graph] of graphs) {
    for (const f of graph) {
      if (changed.has(f)) {
        out.push(name);
        break;
      }
    }
  }
  return out.sort();
}

export interface Verdict {
  ok: boolean;
  /** Changed functions the cloud redeployed after the push. */
  deployed: string[];
  /** Declared functions the cloud lacks, or holds in a status other than ACTIVE. */
  missing: string[];
  /** Changed functions whose cloud copy is older than the push. */
  stale: string[];
}

/** Judges the cloud against the push: `since` is the pushed commit's time
 *  (ms). */
export function judge(declared: string[], changed: string[], cloud: CloudFunction[], since: number): Verdict {
  const bySlug = new Map(cloud.map((f) => [f.slug, f]));
  const missing = declared.filter((n) => bySlug.get(n)?.status !== "ACTIVE").sort();
  const deployed: string[] = [];
  const stale: string[] = [];
  for (const n of changed) {
    const f = bySlug.get(n);
    if (!f || f.status !== "ACTIVE") continue; // already in missing
    (f.updated_at >= since ? deployed : stale).push(n);
  }
  return { ok: missing.length === 0 && stale.length === 0, deployed, missing, stale };
}

/** Parses `supabase functions list -o json`; throws on anything but a list
 *  of functions, so a failed call is never read as an empty cloud. */
export function parseCloud(json: string): CloudFunction[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) throw new Error("supabase functions list did not print a JSON list");
  return data.map((f) => {
    if (typeof f?.slug !== "string" || typeof f?.status !== "string" || typeof f?.updated_at !== "number") {
      throw new Error(`supabase functions list printed an entry without slug, status and updated_at: ${JSON.stringify(f)}`);
    }
    return { slug: f.slug, status: f.status, updated_at: f.updated_at, version: f.version };
  });
}

/** The Markdown the step summary and the log show. */
export function render(v: Verdict, cloud: CloudFunction[], declaredCount: number, sha: string): string {
  const bySlug = new Map(cloud.map((f) => [f.slug, f]));
  const line = (n: string) => {
    const f = bySlug.get(n);
    return f ? `- \`${n}\` v${f.version ?? "?"} · ${new Date(f.updated_at).toISOString()} · ${f.status}` : `- \`${n}\` · not in the cloud`;
  };
  const out = [
    `### Deploy proof for ${sha.slice(0, 9)}: ${v.ok ? "deployed" : "NOT deployed"}`,
    "",
    `${declaredCount - v.missing.length} of ${declaredCount} declared functions are ACTIVE in the cloud.`,
    "",
  ];
  if (v.deployed.length) out.push(`Redeployed after this push (${v.deployed.length}):`);
  else if (!v.stale.length) out.push("This push changed no function's code; nothing had to be redeployed.");
  for (const n of v.deployed) out.push(line(n));
  if (v.stale.length) {
    out.push("", `Changed by this push but NOT redeployed (${v.stale.length}):`);
    for (const n of v.stale) out.push(line(n));
  }
  if (v.missing.length) {
    out.push("", `Declared in config.toml but missing or not ACTIVE (${v.missing.length}):`);
    for (const n of v.missing) out.push(line(n));
  }
  return out.join("\n") + "\n";
}

// ── Migrations and judge-time main (MESITA-7668) ────────────────────────────

export const MIGRATIONS = "supabase/supabase/migrations";

/** The versions of the migration files among `paths` (`<14 digits>_<name>.sql`), ascending. */
export function migrationVersions(paths: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const p of paths) {
    const m = /(?:^|\/)(\d{14})_[^/]+\.sql$/.exec(p.trim());
    if (m) out.add(m[1]);
  }
  return [...out].sort();
}

/** `names` less what main no longer holds. `onMain` null (main could not be
 *  read) keeps them all: the push's own tree is then the only judge. */
export function stillOnMain(names: string[], onMain: string[] | null): string[] {
  if (onMain === null) return names;
  const kept = new Set(onMain);
  return names.filter((n) => kept.has(n));
}

/** What the ledger owes a push: the newest version at the pushed commit and
 *  every version the push added, ascending. */
export function owedMigrations(atSha: string[], added: string[]): string[] {
  const newest = [...atSha].sort().at(-1);
  return [...new Set([...(newest ? [newest] : []), ...added])].sort();
}

/** The read-only query that asks the ledger for `versions`. Throws on anything
 *  but 14-digit versions, so no file name ever reaches the SQL. */
export function ledgerSql(versions: string[]): string {
  for (const v of versions) if (!/^\d{14}$/.test(v)) throw new Error(`not a migration version: ${v}`);
  return `select version from supabase_migrations.schema_migrations where version in (${versions.map((v) => `'${v}'`).join(", ")}) order by version`;
}

/** Parses the ledger rows `supabase db query -o json` prints; throws on
 *  anything but a list of versions, so a failed read is never an empty ledger. */
export function parseLedger(json: string): Set<string> {
  const data: unknown = JSON.parse(json);
  const rows = Array.isArray(data) ? data : (data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) throw new Error("the ledger query did not print a JSON list");
  return new Set(rows.map((r) => {
    if (typeof r?.version !== "string") throw new Error(`the ledger query printed a row without a version: ${JSON.stringify(r)}`);
    return r.version;
  }));
}

/** The owed versions the ledger lacks, ascending. */
export function pendingMigrations(owed: string[], ledger: Set<string>): string[] {
  return owed.filter((v) => !ledger.has(v));
}

/** The migrations half of the summary. */
export function renderMigrations(owed: string[], pending: string[]): string {
  if (owed.length === 0) return "\nMigrations: main holds none of this push's; nothing is owed.\n";
  const applied = owed.filter((v) => !pending.includes(v));
  const out = ["", `Migrations: ${applied.length} of ${owed.length} owed version(s) are in the ledger.`];
  for (const v of applied) out.push(`- \`${v}\` · applied`);
  for (const v of pending) out.push(`- \`${v}\` · NOT in the ledger`);
  return out.join("\n") + "\n";
}
