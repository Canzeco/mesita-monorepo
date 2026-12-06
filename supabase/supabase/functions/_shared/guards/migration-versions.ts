// MESITA-5636 — a new migration is judged against main as it is NOW.
//
// The ledger (supabase_migrations.schema_migrations) is keyed by the
// filename's version. `migration-versions.test.ts` refuses two files with one
// version in a tree, but a PR's tree is the one its checks ran on: main can
// gain the same version afterwards, and the PR still merges on its old green.
// The cloud then skips the second file as already applied. This is the pure
// half: which of a PR's added migrations current main refuses, and why.
// supabase/scripts/check-migration-versions.ts reads git and prints.

//
// MESITA-5840 — that judgement runs in a check, and a check is read at merge
// as it was when it ran: a PR merged in the minute after main gained a later
// migration still merged on its old green (twice in half an hour). So the
// newest migration is also NAMED, on one line of `migrations.newest`, and a PR
// that adds a migration must put its own there. Two such PRs change the same
// line, so the moment one lands the other conflicts with main and GitHub
// itself refuses the merge: no check to wait for, no window.

export type Refusal = {
  file: string;
  code: "MIGRATION_VERSION_TAKEN" | "MIGRATION_VERSION_OLD" | "MIGRATION_NEWEST_UNNAMED";
  message: string;
};

/** Repo path of the one-line file that names the newest migration. */
export const NEWEST_FILE = "supabase/supabase/migrations.newest";

const versionOf = (name: string) => name.split("_")[0];

/** Versions are digit strings of several lengths (0001 … 20261212100000): compare as numbers. */
function later(a: string, b: string): boolean {
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) return BigInt(a) > BigInt(b);
  return a > b;
}

const sqlNames = (names: string[]) => names.map((n) => n.split("/").pop()!).filter((n) => n.endsWith(".sql"));

/** The newest of some migration files, by version. */
export function newestOf(names: string[]): string | undefined {
  let newest: string | undefined;
  for (const n of sqlNames(names)) if (newest === undefined || later(versionOf(n), versionOf(newest))) newest = n;
  return newest;
}

/** A UTC moment as a migration version, YYYYMMDDHHMMSS. */
function stamp(d: Date): string {
  return d.toISOString().replace(/\D/g, "").slice(0, 14);
}

/**
 * MESITA-5980 — the version a new migration takes: one minute after the newest
 * of `names` (main's files and the branch's own), or now (UTC, to the minute)
 * when that is later. Versions already run ahead of the calendar and the
 * ratchet (MESITA-2588) never goes back, so nobody types a stamp by hand.
 */
export function nextVersion(names: string[], now: Date): string {
  const floor = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  const newest = newestOf(names);
  const m = newest && /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(versionOf(newest));
  if (!m) return stamp(floor);
  const next = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5] + 1, 0));
  return stamp(next > floor ? next : floor);
}

/** The name `migrations.newest` holds: its one line that is neither blank nor a `#` comment. */
export function namedNewest(text: string | null): string | undefined {
  const lines = (text ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  return lines.length === 1 ? lines[0] : undefined;
}

/** `migrations.newest` with its name line set to `name`; the comment lines stay. */
export function withNewest(text: string | null, name: string): string {
  const comments = (text ?? "").split("\n").filter((l) => l.trim().startsWith("#"));
  return [...comments, name, ""].join("\n");
}

/**
 * `added`: the migration files a PR adds. `main`: every migration file on
 * current main. A file main already holds under the same name is that same
 * migration (the PR landed, or main was merged in) and is not judged.
 */
export function judgeAdded(added: string[], main: string[]): Refusal[] {
  const onMain = sqlNames(main);
  const names = new Set(onMain);
  const byVersion = new Map(onMain.map((n) => [versionOf(n), n]));
  const newest = newestOf(onMain);
  const retimestamp = newest === undefined
    ? ""
    : ` Re-timestamp it to a version later than ${versionOf(newest)} (main's newest, ${newest}), then push.`;

  const refusals: Refusal[] = [];
  for (const file of sqlNames(added).sort()) {
    if (names.has(file)) continue;
    const version = versionOf(file);
    const holder = byVersion.get(version);
    if (holder) {
      refusals.push({
        file,
        code: "MIGRATION_VERSION_TAKEN",
        message: `${file} carries version ${version}, which main already holds as ${holder}: the ledger is keyed by version, so the cloud would skip this file as already applied.${retimestamp}`,
      });
    } else if (newest !== undefined && later(versionOf(newest), version)) {
      refusals.push({
        file,
        code: "MIGRATION_VERSION_OLD",
        message: `${file} (version ${version}) is older than main's newest migration.${retimestamp}`,
      });
    }
  }
  return refusals;
}

/**
 * `added` and `main` as in `judgeAdded`. `tree`: every migration file in the
 * tree that would land. `newestText`: the content of `migrations.newest` in
 * that tree, null when it is absent. A PR that adds a migration must name the
 * tree's newest there; a PR that adds none is not judged, so a stale line on
 * main blocks nobody and the next migration PR rewrites it.
 */
export function judgeNewest(added: string[], main: string[], tree: string[], newestText: string | null): Refusal[] {
  const onMain = new Set(sqlNames(main));
  const fresh = sqlNames(added).filter((n) => !onMain.has(n));
  if (fresh.length === 0) return [];
  const newest = newestOf([...tree, ...fresh])!;
  const named = namedNewest(newestText);
  if (named === newest) return [];
  return [{
    file: newestOf(fresh)!,
    code: "MIGRATION_NEWEST_UNNAMED",
    message: `${NEWEST_FILE} names ${named ?? "no single migration"}, and the newest migration here is ${newest}. ` +
      `Run \`cd supabase && deno task migration-versions --base origin/main --write\`, commit the file, then push. ` +
      `Every PR that adds a migration changes that one line, so when another lands first GitHub refuses this one as a conflict; ` +
      `after taking main in, re-timestamp this migration to a version later than main's newest if it is not, and name it there again.`,
  }];
}
