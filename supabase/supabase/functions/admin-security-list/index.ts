// Supabase Edge Function — admin-security-list
//
// MESITA-4899, Admin › Security: the suspended guests (newest first, reinstated
// ones after) and the last closed tickets (none since MESITA-5464 removed
// waiter codes; the past ones stay listed).
//
// Body: {}
// Response: { ok: true, suspensions: [{ id, guest, place, closures, suspended_at,
//             reinstated_at }], closures: [{ id, guest, place, created_at }],
//             suspensionsCap, closuresCap, suspensionsCapped, closuresCapped }
//   The two caps are the most rows each list holds (MESITA-6015); a `capped`
//   flag is true when the list has more rows than that (each is read one past
//   its cap), so the page can say the list is cut.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";

type Who = { consumers: { first_name: string | null; code: string | null } | null; places: { name: string | null } | null };
const names = (r: Who) => ({
  guest: `${r.consumers?.first_name?.trim() || "A guest"}${r.consumers?.code ? ` · #${r.consumers.code}` : ""}`,
  place: r.places?.name ?? null,
});
const WHO = "consumers(first_name, code), places(name)";
const SUSPENSIONS_CAP = 100;
const CLOSURES_CAP = 50;

serveJson("admin-security-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const [s, c] = await Promise.all([
    ctx.admin.from("consumer_suspensions").select(`id, closures, suspended_at, reinstated_at, ${WHO}`).order("reinstated_at", { ascending: false, nullsFirst: true }).order("suspended_at", { ascending: false }).limit(SUSPENSIONS_CAP + 1),
    ctx.admin.from("consumer_bill_closures").select(`id, created_at, ${WHO}`).order("created_at", { ascending: false }).limit(CLOSURES_CAP + 1),
  ]);
  const error = s.error ?? c.error;
  if (error) return json({ ok: false, error: `security: ${error.message}` }, 500);
  type S = Who & { id: string; closures: number; suspended_at: string; reinstated_at: string | null };
  type C = Who & { id: string; created_at: string };
  const sRows = (s.data ?? []) as unknown as S[];
  const cRows = (c.data ?? []) as unknown as C[];
  return json({
    ok: true,
    suspensions: sRows.slice(0, SUSPENSIONS_CAP).map((r) => ({ id: r.id, ...names(r), closures: r.closures, suspended_at: r.suspended_at, reinstated_at: r.reinstated_at })),
    closures: cRows.slice(0, CLOSURES_CAP).map((r) => ({ id: r.id, ...names(r), created_at: r.created_at })),
    suspensionsCap: SUSPENSIONS_CAP,
    closuresCap: CLOSURES_CAP,
    suspensionsCapped: sRows.length > SUSPENSIONS_CAP,
    closuresCapped: cRows.length > CLOSURES_CAP,
  });
});
