// MESITA-5636 — a new migration is judged against main as it is NOW.
//
// The ledger (supabase_migrations.schema_migrations) is keyed by the
// filename's version. `migration-versions.test.ts` refuses two files with one
// version in a tree, but a PR's tree is the one its checks ran on: main can
// gain the same version afterwards, and the PR still merges on its old green.
// The cloud then skips the second file as already applied. This is the pure
// half: which of a PR's added migrations current main refuses, and why.
// supabase/scripts/check-migration-versions.ts reads git and prints.

export type Refusal = { file: string; code: "MIGRATION_VERSION_TAKEN" | "MIGRATION_VERSION_OLD"; message: string };

const versionOf = (name: string) => name.split("_")[0];

/** Versions are digit strings of several lengths (0001 … 20261212100000): compare as numbers. */
function later(a: string, b: string): boolean {
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) return BigInt(a) > BigInt(b);
  return a > b;
}

const sqlNames = (names: string[]) => names.map((n) => n.split("/").pop()!).filter((n) => n.endsWith(".sql"));

/**
 * `added`: the migration files a PR adds. `main`: every migration file on
 * current main. A file main already holds under the same name is that same
 * migration (the PR landed, or main was merged in) and is not judged.
 */
export function judgeAdded(added: string[], main: string[]): Refusal[] {
  const onMain = sqlNames(main);
  const names = new Set(onMain);
  const byVersion = new Map(onMain.map((n) => [versionOf(n), n]));
  let newest: string | undefined;
  for (const n of onMain) if (newest === undefined || later(versionOf(n), versionOf(newest))) newest = n;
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
