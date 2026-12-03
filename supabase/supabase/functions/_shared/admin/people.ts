// Admin › Manage › Consumers and Managers (MESITA-5386): the pure half and
// the shared reads of admin-web-list-consumers and admin-web-list-managers.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { nonBlank } from "../core/input.ts";

/** A guest's display name: full name, else first + last, else a placeholder. */
export function personName(r: { full_name?: unknown; first_name?: unknown; last_name?: unknown }): string {
  return nonBlank(r.full_name) ??
    ([nonBlank(r.first_name), nonBlank(r.last_name)].filter(Boolean).join(" ") || "No name yet");
}

/** Every auth user's email by id, a page at a time. Throws on a failed page. */
export async function authEmails(admin: SupabaseClient): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const perPage = 1000;
  for (let page = 1;; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    for (const u of data.users) if (u.email) out.set(u.id, u.email);
    if (data.users.length < perPage) return out;
  }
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
