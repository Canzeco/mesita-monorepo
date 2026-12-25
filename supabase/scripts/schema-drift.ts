// deno task schema-drift <repo.json> <cloud.json> [--full] [--ignore kind,kind]
//
// Compares two outputs of scripts/schema-fingerprint.sql (`supabase db query
// -f scripts/schema-fingerprint.sql -o json`): the database CI builds from
// the migrations, and the cloud. Prints every object only one side has and
// every object whose definition differs. Exit 1 when anything differs.
//
// The repo side is the `schema-fingerprint` artifact of the pgTAP job; the
// cloud side is `supabase db query --linked -f scripts/schema-fingerprint.sql
// -o json`, run from supabase/ (MESITA-7800).

export type Row = { kind: string; name: string; def: string };
export type Drift = { key: string; side: "repo only" | "cloud only" | "differs"; repo?: string; cloud?: string };

/** Rows the two databases are allowed to disagree on: the image's own extension versions. */
const DEFAULT_IGNORED = ["extension_version"];

export function parseRows(text: string): Row[] {
  const data = JSON.parse(text);
  const rows = Array.isArray(data) ? data : data.rows;
  if (!Array.isArray(rows)) throw new Error("no rows: expected the JSON `supabase db query -o json` prints");
  return rows.map((r) => ({ kind: String(r.kind), name: String(r.name), def: String(r.def ?? "") }));
}

/** Whitespace is not schema: Postgres prints the same body with different line ends per platform. */
function normal(def: string): string {
  return def.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
}

export function diffRows(repo: Row[], cloud: Row[], ignored: string[] = DEFAULT_IGNORED): Drift[] {
  const index = (rows: Row[]) => {
    const m = new Map<string, string>();
    for (const r of rows) {
      if (ignored.includes(r.kind)) continue;
      const key = `${r.kind} ${r.name}`;
      if (m.has(key)) throw new Error(`two rows named ${key}: the fingerprint query must name each object once`);
      m.set(key, normal(r.def));
    }
    return m;
  };
  const a = index(repo);
  const b = index(cloud);
  const out: Drift[] = [];
  for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const x = a.get(key);
    const y = b.get(key);
    if (x === undefined) out.push({ key, side: "cloud only", cloud: y });
    else if (y === undefined) out.push({ key, side: "repo only", repo: x });
    else if (x !== y) out.push({ key, side: "differs", repo: x, cloud: y });
  }
  return out;
}

if (import.meta.main) {
  const args = [...Deno.args];
  const full = args.includes("--full");
  const at = args.indexOf("--ignore");
  const ignored = at >= 0 ? [...DEFAULT_IGNORED, ...args[at + 1].split(",")] : DEFAULT_IGNORED;
  const files = args.filter((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1));
  if (files.length !== 2) {
    console.error("usage: deno task schema-drift <repo.json> <cloud.json> [--full] [--ignore kind,kind]");
    Deno.exit(2);
  }
  const repo = parseRows(await Deno.readTextFile(files[0]));
  const cloud = parseRows(await Deno.readTextFile(files[1]));
  const drift = diffRows(repo, cloud, ignored);
  const clip = (s: string | undefined) => (full || (s ?? "").length <= 300 ? s ?? "" : `${(s ?? "").slice(0, 300)}… (${(s ?? "").length} chars, --full prints all)`);
  for (const d of drift) {
    console.log(`${d.side}: ${d.key}`);
    if (d.repo !== undefined) console.log(`  repo:  ${clip(d.repo).replace(/\n/g, "\n         ")}`);
    if (d.cloud !== undefined) console.log(`  cloud: ${clip(d.cloud).replace(/\n/g, "\n         ")}`);
  }
  const by = (side: Drift["side"]) => drift.filter((d) => d.side === side).length;
  console.log(
    `schema-drift: ${repo.length} repo rows, ${cloud.length} cloud rows; ${by("repo only")} repo only, ${by("cloud only")} cloud only, ${by("differs")} differ`,
  );
  Deno.exit(drift.length === 0 ? 0 : 1);
}
