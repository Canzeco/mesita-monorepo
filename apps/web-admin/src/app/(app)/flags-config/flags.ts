// One feature flag as the page draws it. The list is the server's
// (_shared/core/flags.ts in supabase): the console keeps no copy of the names.
/** The words actions.ts answers a refused save with (someone saved since this
 *  page loaded, or the page holds no stamp): the page offers Reload beside it.
 *  Kept equal to actions.ts's CONFLICT; if they drift, the page shows the
 *  server's words as a plain error, without the Reload button. */
export const FLAGS_CONFLICT = "Config changed, reload";

export type FlagRow = {
  name: string;
  /** What turning it on shows. */
  about: string;
  /** The server path that reads it, or null while nothing does yet. */
  reader: string | null;
  on: boolean;
};

/** The `flags` section's answer as rows: on only for the boolean true. */
export function flagRows(data: { config?: unknown; known?: unknown }): FlagRow[] {
  const states = (data.config && typeof data.config === "object" ? data.config : {}) as Record<string, unknown>;
  const known = Array.isArray(data.known) ? data.known : [];
  const rows: FlagRow[] = [];
  for (const entry of known) {
    const k = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    if (typeof k.name !== "string" || k.name === "") continue;
    rows.push({
      name: k.name,
      about: typeof k.about === "string" ? k.about : "",
      reader: typeof k.reader === "string" && k.reader !== "" ? k.reader : null,
      on: states[k.name] === true,
    });
  }
  return rows;
}

/** Only the flags that differ from what was loaded: the save is a per-flag merge. */
export function flagChanges(rows: FlagRow[], saved: FlagRow[]): Record<string, boolean> {
  const before = new Map(saved.map((r) => [r.name, r.on]));
  const changes: Record<string, boolean> = {};
  for (const r of rows) if (before.get(r.name) !== r.on) changes[r.name] = r.on;
  return changes;
}

/** True when none of the flags in `changes` moved between what the page loaded
 *  and what is stored now. `updated_at` is the whole app_config row's, so a
 *  save of any other section answers this page 409; when its own flags are
 *  untouched the save is safe to resend on the fresh stamp (the money-config.ts
 *  pattern). A flag the page did not hold counts as off, as flagRows reads it. */
export function flagsUntouched(changes: Record<string, boolean>, loaded: FlagRow[], fresh: FlagRow[]): boolean {
  const was = new Map(loaded.map((r) => [r.name, r.on]));
  const now = new Map(fresh.map((r) => [r.name, r.on]));
  return Object.keys(changes).every((k) => (was.get(k) ?? false) === (now.get(k) ?? false));
}
