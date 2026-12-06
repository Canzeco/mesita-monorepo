// Admin › Manage › Consumers and Managers (MESITA-5386): the pure half and
// the shared reads of admin-consumers-list and admin-members-list.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { nonBlank } from "../core/input.ts";

/** A guest's display name: full name, else first + last, else a placeholder. */
export function personName(r: { full_name?: unknown; first_name?: unknown; last_name?: unknown }): string {
  return nonBlank(r.full_name) ??
    ([nonBlank(r.first_name), nonBlank(r.last_name)].filter(Boolean).join(" ") || "No name yet");
}

/** Auth users' emails by id, a page at a time. With `wanted`, reading stops
 *  as soon as every wanted id has an email (MESITA-6203): a list of a few
 *  managers does not walk every account. Throws on a failed page. */
export async function authEmails(admin: SupabaseClient, wanted?: ReadonlySet<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const perPage = 1000;
  const missing = wanted ? new Set(wanted) : null;
  if (missing && missing.size === 0) return out;
  for (let page = 1;; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      if (!u.email) continue;
      out.set(u.id, u.email);
      missing?.delete(u.id);
    }
    if (data.users.length < perPage || (missing && missing.size === 0)) return out;
  }
}

/** The filter that continues a (created_at desc, id desc) read after `row`:
 *  a key, not an offset, so a guest created mid-read is never skipped or
 *  shown twice (MESITA-6203). */
export function afterNewest(row: { created_at: string; id: string }): string {
  const at = `"${row.created_at}"`;
  const id = `"${row.id}"`;
  return `created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`;
}

const PAGE = 500;
type Page<T> = { data: T[] | null; error: { message: string } | null };

/** Every row of an ordered read, a page at a time (PostgREST caps one answer
 *  at max_rows). Throws on a failed page: a part is never shown as the whole.
 *  (Moved from the deleted vip-codes.ts, MESITA-5455.) */
export async function readAllPages<T>(read: (from: number, to: number) => PromiseLike<Page<T>>, page = PAGE): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await read(out.length, out.length + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < page) return out;
  }
}
