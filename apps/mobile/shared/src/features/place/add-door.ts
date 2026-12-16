import { router } from "expo-router";

/** A Google place Mesita does not have yet. `name` may be empty (a link). */
export type AddTarget = { gid: string; name: string; address: string | null };

/** Every Add of one known place, from Home, Search, Saved or the Add page:
 *  its own page, with Google's photo and the two products (MESITA-7138). */
export function openAddPlace({ gid, name, address }: AddTarget): void {
  router.push({ pathname: "/place/add-place", params: { gid, name, ...(address ? { address } : {}) } });
}
