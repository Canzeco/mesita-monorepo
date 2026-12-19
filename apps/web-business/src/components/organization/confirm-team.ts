// Who would reach which places once an owner groups them (MESITA-7443). Pure,
// so the consent screen's one risk, a person gaining a place nobody saw, is
// tested.

import type { OrganizationSetup } from "@/lib/api/organization";
import type { InviteRole } from "@/lib/api/team";

export type Reach = {
  consumer_id: string;
  label: string;
  /** The places they open today, and the ones they would gain. */
  has: string[];
  gains: string[];
  /** The role offered first: the weaker of two, so nobody is raised unseen. */
  role: InviteRole;
};

/** Everyone but the owner with a seat on any of `placeIds`. */
export function reachOf(setup: OrganizationSetup, placeIds: string[]): Reach[] {
  const people = new Map(setup.people.map((p) => [p.consumer_id, p]));
  const seats = setup.seats.filter((s) => placeIds.includes(s.place_id));
  return [...new Set(seats.map((s) => s.consumer_id))].map((id) => {
    const own = seats.filter((s) => s.consumer_id === id);
    const has = own.map((s) => s.place_id);
    const p = people.get(id);
    return {
      consumer_id: id,
      label: p?.name ?? p?.email ?? "?",
      has,
      gains: placeIds.filter((x) => !has.includes(x)),
      role: own.some((s) => s.role === "viewer") ? "viewer" : "editor",
    };
  });
}
