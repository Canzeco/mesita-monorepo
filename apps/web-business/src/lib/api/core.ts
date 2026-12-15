// The Business app's server actions over its own Edge Functions
// (MESITA-3103), one file per area under lib/api/. Each returns the Result
// shape the screens branch on; the server decides who may see or change a
// place, never these wrappers.
//
// This file is the shared core. It is not "use server": a server-action
// file may export only async functions, and `fail` is not one.

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string | null };

export function fail(r: { error: string; code: string | null }): { ok: false; error: string; code: string | null } {
  return { ok: false, error: r.error, code: r.code };
}
