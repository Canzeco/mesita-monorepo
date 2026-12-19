// admin-organizations-list's read (MESITA-7447). Two organizations of one
// name, or one owner's two, are told apart by the owner's email and places.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { nonBlank } from "../core/input.ts";
import { afterNewest, authEmails, personName } from "./people.ts";
import { readKeyset } from "./read-capped.ts";

const SELECT = "id, name, owner_id, created_at, consumers!organizations_owner_id_fkey(full_name, first_name, last_name), organization_places(places(name, place_members(consumer_id, revoked_at)))";

type Raw = {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  consumers: Parameters<typeof personName>[0] | null;
  organization_places: { places: { name: string | null; place_members: { consumer_id: string; revoked_at: string | null }[] } | null }[];
};

export async function listAllOrganizations(admin: SupabaseClient): Promise<Response> {
  try {
    const rows = await readKeyset<Raw>((after, limit) => {
      let q = admin.from("organizations").select(SELECT);
      if (after) q = q.or(afterNewest(after));
      return q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit) as unknown as PromiseLike<
        { data: Raw[] | null; error: { message: string } | null }
      >;
    });
    const emails = await authEmails(admin, new Set(rows.map((r) => r.owner_id)));
    return json({
      ok: true,
      organizations: rows.map((r) => {
        const places = r.organization_places.flatMap((p) => (p.places ? [p.places] : []));
        const team = new Set([r.owner_id, ...places.flatMap((p) => p.place_members.filter((m) => m.revoked_at === null).map((m) => m.consumer_id))]);
        return {
          id: r.id,
          name: r.name,
          ownerId: r.owner_id,
          owner: r.consumers ? personName(r.consumers) : "No name yet",
          email: emails.get(r.owner_id) ?? null,
          places: places.map((p) => nonBlank(p.name) ?? "Unnamed place").sort((a, b) => a.localeCompare(b)),
          members: team.size,
          createdAt: r.created_at,
        };
      }),
    });
  } catch (err) {
    return json({ ok: false, error: `list_failed: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }
}
