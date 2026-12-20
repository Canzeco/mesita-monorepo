"use client";

// Places, top to bottom (MESITA-7544, Pato 2026-12-20: "the add new place and
// current places must be clearer"): your places first, with the page's one
// button, Add a place; the button opens the search on top in its own box,
// which Cancel closes. Someone who runs no place yet gets the search open,
// with nothing to close; so does a return from Checkout, which the search
// finishes.

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { MyOrganization, MyPlace } from "@/lib/api/identity";
import type { OrganizationPlace } from "@/lib/api/organization";
import { ClaimSearch } from "./ClaimSearch";
import { PlacesBoard } from "./PlacesBoard";

export function PlacesBody({
  places,
  isSuperAdmin,
  organizations,
  ownPlaces,
}: {
  places: MyPlace[];
  isSuperAdmin: boolean;
  organizations: MyOrganization[];
  ownPlaces: OrganizationPlace[] | null;
}) {
  const first = !places.some((p) => p.state === "owner");
  const params = useSearchParams();
  const [adding, setAdding] = useState(() => params.has("place_create"));
  const open = first || adding;
  return (
    <div className="flex w-full flex-col gap-10">
      {open ? (
        <div id="find" className="scroll-mt-24">
          <ClaimSearch browse={first} onCancel={first ? undefined : () => setAdding(false)} />
        </div>
      ) : null}
      <PlacesBoard places={places} isSuperAdmin={isSuperAdmin} organizations={organizations} ownPlaces={ownPlaces} onAdd={open ? null : () => setAdding(true)} />
    </div>
  );
}
