"use client";

// The Places pill of the organization's page (MESITA-7545; its own page until
// then, MESITA-7544): the organization's places, then what waits for an
// answer. Add a place, in the page's header, opens the search on top in its
// own box, which Cancel closes. An organization of yours with no place yet
// gets the search open, with nothing to close; so does a return from
// Checkout, which the search finishes.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { MyPlace } from "@/lib/api/identity";
import type { OrganizationPlace } from "@/lib/api/organization";
import { ClaimSearch } from "./ClaimSearch";
import { PlacesBoard } from "./PlacesBoard";

export function PlacesBody({
  organizationId,
  places,
  roles,
  asked,
  isSuperAdmin,
  canAdd,
  canRemove,
  canMove,
  adding: asks,
}: {
  organizationId: string;
  places: OrganizationPlace[];
  /** Your role on a place you do not own, by place. */
  roles: Record<string, string>;
  /** Your claims and asks to join with no seat yet; on your own organization. */
  asked: MyPlace[];
  isSuperAdmin: boolean;
  /** Your own organization: a place you add joins it. */
  canAdd: boolean;
  canRemove: boolean;
  canMove: boolean;
  /** The header's Add a place was pressed (?add=1). */
  adding: boolean;
}) {
  const first = canAdd && places.length === 0;
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [adding, setAdding] = useState(() => asks || params.has("place_create"));
  const open = canAdd && (first || adding);
  return (
    <div className="flex w-full flex-col gap-10">
      {open ? (
        <div id="find" className="scroll-mt-24">
          <ClaimSearch
            browse={first}
            onCancel={
              first
                ? undefined
                : () => {
                    setAdding(false);
                    if (params.has("add")) router.replace(pathname);
                  }
            }
          />
        </div>
      ) : null}
      <PlacesBoard organizationId={organizationId} places={places} roles={roles} asked={asked} isSuperAdmin={isSuperAdmin} canRemove={canRemove} canMove={canMove} hideEmpty={first} yours={canAdd} />
    </div>
  );
}
