"use client";

// Objects › Organizations (MESITA-7447), in the one Objects table. Two of one
// name are told apart by their owner's email. A name opens its page in Mesita
// Business, where staff rename it, run its team and give it a new owner.

import { BuildingsIcon } from "@phosphor-icons/react";
import { FOCUS_RING_CLASS } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessOrganizationHref } from "@/lib/business-url";
import { formatShortDate } from "@/lib/format";
import type { Organization } from "./actions";

const COLUMNS: readonly ObjectColumn<Organization>[] = [
  {
    label: "Name",
    cell: (o) => (
      <PlaceDoor href={businessOrganizationHref(o.id)} className={`rounded-sm underline-offset-4 hover:underline ${FOCUS_RING_CLASS}`}>
        {o.name}
      </PlaceDoor>
    ),
  },
  { label: "Owner", cell: (o) => o.email ?? o.owner },
  { label: "Places", numeric: true, cell: (o) => o.places.length },
  { label: "Which places", wrap: true, cell: (o) => o.places.join(", ") || null },
  { label: "Members", numeric: true, cell: (o) => o.members },
  { label: "Since", cell: (o) => formatShortDate(o.createdAt) },
];

const words = (o: Organization) => [o.name, o.email, o.owner, ...o.places];

export function OrganizationsClient({ organizations, loadError }: { organizations: Organization[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<BuildingsIcon aria-hidden />}
      title="Organizations"
      rows={organizations}
      rowKey={(o) => o.id}
      columns={COLUMNS}
      words={words}
      placeholder="Name, owner's email or place"
      empty="No one has named a business yet."
      loadError={loadError}
    />
  );
}
