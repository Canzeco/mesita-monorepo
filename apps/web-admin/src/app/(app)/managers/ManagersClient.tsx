"use client";

// Objects › Managers (MESITA-5386): one row per person and place, in the one
// Objects table. A person is their email or phone: no name and no member
// number (MESITA-7371, Pato: "don't ask about manager name. who cares").

import { StorefrontIcon } from "@phosphor-icons/react";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, humanizeCode } from "@/lib/format";
import type { Manager } from "./actions";

const METHOD: Record<string, string> = { phone_code: "Phone call code" };

const COLUMNS: readonly ObjectColumn<Manager>[] = [
  { label: "Person", cell: (m) => m.email ?? m.phone ?? "No email or phone" },
  { label: "Phone", cell: (m) => m.phone },
  { label: "Place", cell: (m) => <PlaceName id={m.placeId}>{m.place}</PlaceName> },
  { label: "Role", cell: (m) => (m.role ? humanizeCode(m.role) : null) },
  { label: "Proved by", cell: (m) => (m.method ? (METHOD[m.method] ?? humanizeCode(m.method)) : null) },
  { label: "Since", cell: (m) => formatShortDate(m.verifiedAt ?? m.createdAt) },
];

const words = (m: Manager) => [m.email, m.phone, m.place];

export function ManagersClient({ managers, loadError }: { managers: Manager[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<StorefrontIcon aria-hidden />}
      title="Managers"
      rows={managers}
      rowKey={(m) => m.id}
      columns={COLUMNS}
      words={words}
      placeholder="Email, phone or place"
      empty="No one manages a place yet."
      loadError={loadError}
    />
  );
}
