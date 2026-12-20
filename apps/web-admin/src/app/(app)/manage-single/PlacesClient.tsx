"use client";

// Objects › Places (MESITA-7416): every place Mesita holds, in the one Objects
// table. A name opens the place in the Business app. Finding a place on
// Google, creating and rebuilding are on Multiple Places.

import { BuildingIcon } from "@phosphor-icons/react";
import { Chip } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatCount } from "@/lib/format";
import { mesitaRow, placeWord, STATE_TONE } from "../manage-multiple/list-rows";
import type { PlaceHit } from "../manage-multiple/place-hit";

const word = (p: PlaceHit) => placeWord(mesitaRow(p));

const COLUMNS: readonly ObjectColumn<PlaceHit>[] = [
  { label: "Place", cell: (p) => <PlaceName id={p.id}>{mesitaRow(p).name}</PlaceName> },
  { label: "State", cell: (p) => <Chip tone={STATE_TONE[word(p)]}>{word(p)}</Chip> },
  { label: "Address", wrap: true, cell: (p) => p.address },
  { label: "Clicks", numeric: true, cell: (p) => (p.viewed == null ? null : formatCount(p.viewed)) },
  { label: "Likes", numeric: true, cell: (p) => (p.saved == null ? null : formatCount(p.saved)) },
];

const words = (p: PlaceHit) => [p.name, p.google_name, p.address, word(p), p.google_place_id];

export function PlacesClient({ places, loadError }: { places: PlaceHit[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<BuildingIcon aria-hidden />}
      title="Places"
      rows={places}
      rowKey={(p) => p.id}
      columns={COLUMNS}
      words={words}
      placeholder="Name, address, state or Google Place ID"
      empty="Mesita holds no place yet. Create one on Multiple Places."
      loadError={loadError}
    />
  );
}
