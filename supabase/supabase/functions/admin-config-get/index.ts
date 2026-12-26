// Supabase Edge Function — admin-config-get
//
// THE admin config read. Two behaviours, one door (MESITA-1724):
//
//   { }                  the Crenup payload — enrichment config, triggers
//                        and the read-only meta blocks, built by
//                        _shared/admin/config-crenup.ts. Deliberately NOT
//                        a section: there is no
//                        admin-web-get-enricher-config because this IS the
//                        Crenup page's load.
//   { runSpend: true }   the same payload plus `runSpend`, the recorded cost
//                        of the last 30 days of builds (the Cost page).
//   { section: "<key>" } one section of public.app_config —
//                        { ok, config, updatedAt }, per
//                        _shared/admin/config-sections.ts (discovery, enricher,
//                        reservations, money, edition, capabilities;
//                        another key is 400).
//
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readConfigSection } from "../_shared/admin/config-sections.ts";
import { readCrenupPayload } from "../_shared/admin/config-crenup.ts";

serveJson("admin-config-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  // Body is OPTIONAL: the Crenup page has always posted `{}`, and an absent or
  // unparseable body must keep meaning "the whole payload", not a 400.
  const body = await readJsonOr<{ section?: unknown; runSpend?: unknown }>(req, {});
  const key = typeof body.section === "string" ? body.section.trim() : "";
  if (key) return await readConfigSection(admin, key);

  return await readCrenupPayload(admin, { runSpend: body.runSpend === true });
});
