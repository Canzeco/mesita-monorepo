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

/** How an account signs in, from Supabase Auth's own record: the providers
 *  it has used (apple, google, phone, email), in a fixed order. */
export function signInMethods(u: { phone?: unknown; app_metadata?: { provider?: unknown; providers?: unknown } | null }): string[] {
  const meta = u.app_metadata ?? {};
  const named = Array.isArray(meta.providers) ? meta.providers : meta.provider ? [meta.provider] : [];
  const set = new Set(named.filter((p): p is string => typeof p === "string" && p !== ""));
  if (typeof u.phone === "string" && u.phone !== "") set.add("phone");
  const order = ["apple", "google", "phone", "email"];
  return [...set].sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99 || a.localeCompare(b));
}

/** Every auth account's email and sign-in methods by id (MESITA-7323), a
 *  page at a time. Throws on a failed page. */
export async function authAccounts(admin: SupabaseClient): Promise<Map<string, { email: string | null; signIn: string[] }>> {
  const out = new Map<string, { email: string | null; signIn: string[] }>();
  const perPage = 1000;
  for (let page = 1;; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    for (const u of data.users) out.set(u.id, { email: u.email || null, signIn: signInMethods(u) });
    if (data.users.length < perPage) return out;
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
